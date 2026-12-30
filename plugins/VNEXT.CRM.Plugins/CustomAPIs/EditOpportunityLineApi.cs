using System;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace VNEXT.CRM.Plugins.CustomAPIs
{
    public class EditOpportunityLineApi : IPlugin
    {
        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var tracing = (ITracingService)serviceProvider.GetService(typeof(ITracingService));
            var factory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = factory.CreateOrganizationService(context.InitiatingUserId);

            string correlationId = context.CorrelationId.ToString();

            try
            {
                if (!context.IsInTransaction)
                    throw new InvalidPluginExecutionException($"[CRM006] Operation must run inside a synchronous transaction. CorrelationId: {correlationId}");

                if (!context.InputParameters.Contains("Target") || !(context.InputParameters["Target"] is EntityReference targetRef) || targetRef.LogicalName != "vn_opportunity")
                    throw new InvalidPluginExecutionException($"[CRM006] Valid Opportunity Target is required. CorrelationId: {correlationId}");

                string operation = GetRequiredString(context, "Operation", correlationId).Trim();
                string expectedRowVersion = NormalizeRowVersion(GetRequiredString(context, "ExpectedRowVersion", correlationId));
                Guid lineId = GetRequiredGuid(context, "LineId", correlationId);

                if (!string.Equals(operation, "Add", StringComparison.Ordinal) &&
                    !string.Equals(operation, "Remove", StringComparison.Ordinal))
                {
                    throw new InvalidPluginExecutionException($"[CRM008] Operation must be 'Add' or 'Remove'. CorrelationId: {correlationId}");
                }

                // جلب الفرصة الأب بالأسماء المنطقية الفعلية
                var oppCols = new ColumnSet(
                    "statecode",
                    "vn_status",
                    "vn_estimatedamount",
                    "vn_maxdiscount",
                    "vn_currentapproval",
                    "vn_approvalstatus",
                    "vn_commandsequence",
                    "transactioncurrencyid"
                );
                Entity opportunity = service.Retrieve("vn_opportunity", targetRef.Id, oppCols);

                int stateCode = opportunity.GetAttributeValue<OptionSetValue>("statecode")?.Value ?? -1;
                int vnStatus = opportunity.GetAttributeValue<OptionSetValue>("vn_status")?.Value ?? -1;

                if (stateCode != 0 || vnStatus != OpportunityStatus.Open)
                    throw new InvalidPluginExecutionException($"[CRM010] Lines can only be edited on an Open Opportunity. CorrelationId: {correlationId}");

                string currentRowVersion = NormalizeRowVersion(opportunity.RowVersion);
                if (!string.IsNullOrEmpty(currentRowVersion) && !string.Equals(currentRowVersion, expectedRowVersion, StringComparison.Ordinal))
                    throw new InvalidPluginExecutionException($"[CRM021] Stale RowVersion detected. Refresh the Opportunity before retrying. CorrelationId: {correlationId}");

                // قفل وتحديث تسلسل الأوامر في الفرصة الأب أولاً (Compare-and-Bump)
                int currentSeq = opportunity.GetAttributeValue<int?>("vn_commandsequence") ?? 0;
                var parentLatch = new Entity("vn_opportunity", targetRef.Id)
                {
                    RowVersion = opportunity.RowVersion
                };
                parentLatch["vn_commandsequence"] = currentSeq + 1;
                service.Update(parentLatch);

                bool wasAlreadyApplied = false;

                if (string.Equals(operation, "Add", StringComparison.Ordinal))
                {
                    if (lineId == Guid.Empty)
                        throw new InvalidPluginExecutionException($"[CRM008] A valid non-empty LineId is required for Add. CorrelationId: {correlationId}");

                    Guid productId = GetRequiredGuid(context, "ProductId", correlationId);
                    decimal quantity = GetRequiredDecimal(context, "Quantity", correlationId);
                    decimal discountPercent = GetRequiredDecimal(context, "DiscountPercent", correlationId);

                    ValidateAddInputs(quantity, discountPercent, correlationId);

                    var existingLines = service.RetrieveMultiple(new QueryExpression("vn_opportunityline")
                    {
                        ColumnSet = new ColumnSet("vn_opportunityid"),
                        Criteria = new FilterExpression
                        {
                            Conditions = { new ConditionExpression("vn_opportunitylineid", ConditionOperator.Equal, lineId) }
                        }
                    });

                    if (existingLines.Entities.Count > 0)
                    {
                        var existingParent = existingLines.Entities[0].GetAttributeValue<EntityReference>("vn_opportunityid");
                        if (existingParent != null && existingParent.Id == targetRef.Id)
                            throw new InvalidPluginExecutionException($"[CRM021] LineId already exists on this Opportunity. CorrelationId: {correlationId}");

                        throw new InvalidPluginExecutionException($"[CRM008] Invalid or conflicting LineId. CorrelationId: {correlationId}");
                    }

                    Entity product = service.Retrieve("vn_product", productId, new ColumnSet("statecode", "vn_name", "vn_sku", "vn_unitprice"));
                    int prodState = product.GetAttributeValue<OptionSetValue>("statecode")?.Value ?? -1;
                    if (prodState != 0)
                        throw new InvalidPluginExecutionException($"[CRM008] Selected Product is inactive. CorrelationId: {correlationId}");

                    string snapshotName = product.GetAttributeValue<string>("vn_name");
                    string snapshotSku = product.GetAttributeValue<string>("vn_sku");
                    decimal unitPrice = product.GetAttributeValue<Money>("vn_unitprice")?.Value ?? 0m;

                    if (unitPrice <= 0m || unitPrice > 1000000m)
                        throw new InvalidPluginExecutionException($"[CRM008] Product unit price is out of valid range. CorrelationId: {correlationId}");

                    // الحسابات المالية الدقيقة (MidpointAwayFromZero)
                    decimal grossAmount = Math.Round(quantity * unitPrice, 2, MidpointRounding.AwayFromZero);
                    decimal discountAmount = Math.Round(grossAmount * discountPercent / 100m, 2, MidpointRounding.AwayFromZero);
                    decimal extendedAmount = grossAmount - discountAmount;

                    var newLine = new Entity("vn_opportunityline", lineId);
                    newLine["vn_name"] = $"{snapshotSku} - {snapshotName}";
                    newLine["vn_opportunityid"] = targetRef;
                    newLine["vn_productid"] = new EntityReference("vn_product", productId);
                    newLine["vn_unitprice"] = new Money(unitPrice);
                    newLine["vn_quantity"] = quantity;
                    newLine["vn_discountpercent"] = discountPercent;
                    newLine["vn_extendedamount"] = extendedAmount;

                    if (opportunity.Contains("transactioncurrencyid"))
                        newLine["transactioncurrencyid"] = opportunity["transactioncurrencyid"];

                    service.Create(newLine);
                }
                else // Remove
                {
                    var lineQuery = new QueryExpression("vn_opportunityline")
                    {
                        ColumnSet = new ColumnSet("vn_opportunityid"),
                        Criteria = new FilterExpression
                        {
                            Conditions = { new ConditionExpression("vn_opportunitylineid", ConditionOperator.Equal, lineId) }
                        }
                    };

                    var foundLines = service.RetrieveMultiple(lineQuery).Entities;
                    if (foundLines.Count == 0)
                    {
                        wasAlreadyApplied = true;
                    }
                    else
                    {
                        var lineParent = foundLines[0].GetAttributeValue<EntityReference>("vn_opportunityid");
                        if (lineParent == null || lineParent.Id != targetRef.Id)
                            throw new InvalidPluginExecutionException($"[CRM008] Line does not belong to the specified Opportunity. CorrelationId: {correlationId}");

                        service.Delete("vn_opportunityline", lineId);
                    }
                }

                // إعادة حساب الإجمالي وأعلى خصم من البنود المتبقية
                var allLinesQuery = new QueryExpression("vn_opportunityline")
                {
                    ColumnSet = new ColumnSet("vn_extendedamount", "vn_discountpercent"),
                    Criteria = new FilterExpression
                    {
                        Conditions =
                        {
                            new ConditionExpression("vn_opportunityid", ConditionOperator.Equal, targetRef.Id),
                            new ConditionExpression("statecode", ConditionOperator.Equal, 0)
                        }
                    }
                };

                var currentLines = service.RetrieveMultiple(allLinesQuery).Entities;
                decimal newTotal = 0m;
                decimal newMaxDiscount = 0m;

                foreach (var line in currentLines)
                {
                    decimal lineNet = line.GetAttributeValue<decimal?>("vn_extendedamount") ?? 0m;
                    decimal lineDisc = line.GetAttributeValue<decimal?>("vn_discountpercent") ?? 0m;

                    newTotal += lineNet;
                    if (lineDisc > newMaxDiscount)
                        newMaxDiscount = lineDisc;
                }

                if (newTotal < 0m || newTotal > 1000000000m)
                    throw new InvalidPluginExecutionException($"[CRM009] Opportunity Total exceeds allowed range. CorrelationId: {correlationId}");

                // تحديث الفرصة الأب وإبطال الموافقة الحالية عند حدوث تغيير فعلي
                var oppUpdate = new Entity("vn_opportunity", targetRef.Id);
                oppUpdate["vn_estimatedamount"] = new Money(newTotal);
                oppUpdate["vn_maxdiscount"] = newMaxDiscount;

                if (!wasAlreadyApplied)
                {
                    var currentApprovalRef = opportunity.GetAttributeValue<EntityReference>("vn_currentapproval");
                    if (currentApprovalRef != null)
                    {
                        Entity approvalReq = service.Retrieve("vn_approvalrequest", currentApprovalRef.Id, new ColumnSet("vn_requeststatus"));
                        int reqStatus = approvalReq.GetAttributeValue<OptionSetValue>("vn_requeststatus")?.Value ?? -1;

                        if (reqStatus == ApprovalRequestStatus.Pending || reqStatus == ApprovalRequestStatus.Approved)
                        {
                            var reqUpdate = new Entity("vn_approvalrequest", currentApprovalRef.Id);
                            reqUpdate["vn_requeststatus"] = new OptionSetValue(ApprovalRequestStatus.Superseded);
                            service.Update(reqUpdate);
                        }

                        oppUpdate["vn_currentapproval"] = null;
                        oppUpdate["vn_approvalstatus"] = new OptionSetValue(OpportunityApprovalStatus.NotRequired);
                    }
                }

                service.Update(oppUpdate);

                context.OutputParameters["LineId"] = lineId;
                context.OutputParameters["Total"] = newTotal;
                context.OutputParameters["WasAlreadyApplied"] = wasAlreadyApplied;
                context.OutputParameters["CorrelationId"] = correlationId;
            }
            catch (InvalidPluginExecutionException)
            {
                throw;
            }
            catch (Exception ex)
            {
                tracing.Trace($"EditOpportunityLineApi Error [{correlationId}]: {ex}");
                throw new InvalidPluginExecutionException($"[CRM009] Unexpected error editing opportunity line: {ex.Message}. CorrelationId: {correlationId}");
            }
        }

        private static void ValidateAddInputs(decimal quantity, decimal discountPercent, string correlationId)
        {
            if (quantity <= 0m || quantity > 10000m || HasMoreDecimalPlaces(quantity, 3))
                throw new InvalidPluginExecutionException($"[CRM008] Quantity must be > 0, <= 10,000, with at most 3 decimal places. CorrelationId: {correlationId}");

            if (discountPercent < 0m || discountPercent > 30m || HasMoreDecimalPlaces(discountPercent, 2))
                throw new InvalidPluginExecutionException($"[CRM008] DiscountPercent must be between 0.00 and 30.00 with at most 2 decimal places. CorrelationId: {correlationId}");
        }

        private static bool HasMoreDecimalPlaces(decimal value, int maxPlaces)
        {
            decimal multiplier = (decimal)Math.Pow(10, maxPlaces);
            return decimal.Truncate(value * multiplier) != (value * multiplier);
        }

        private static string NormalizeRowVersion(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
            string trimmed = raw.Trim();
            if (trimmed.StartsWith("W/\"", StringComparison.OrdinalIgnoreCase) && trimmed.EndsWith("\""))
                return trimmed.Substring(3, trimmed.Length - 4);
            return trimmed.Trim('"');
        }

        private static string GetRequiredString(IPluginExecutionContext context, string name, string correlationId)
        {
            if (!context.InputParameters.Contains(name) || !(context.InputParameters[name] is string val) || string.IsNullOrWhiteSpace(val))
                throw new InvalidPluginExecutionException($"[CRM008] Parameter '{name}' is required. CorrelationId: {correlationId}");
            return val;
        }

        private static Guid GetRequiredGuid(IPluginExecutionContext context, string name, string correlationId)
        {
            if (!context.InputParameters.Contains(name) || !(context.InputParameters[name] is Guid val) || val == Guid.Empty)
                throw new InvalidPluginExecutionException($"[CRM008] Parameter '{name}' must be a valid non-empty Guid. CorrelationId: {correlationId}");
            return val;
        }

        private static decimal GetRequiredDecimal(IPluginExecutionContext context, string name, string correlationId)
        {
            if (!context.InputParameters.Contains(name) || !(context.InputParameters[name] is decimal val))
                throw new InvalidPluginExecutionException($"[CRM008] Parameter '{name}' is required and must be a Decimal. CorrelationId: {correlationId}");
            return val;
        }
    }
}