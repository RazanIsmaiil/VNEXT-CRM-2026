using System;
using System.Text.RegularExpressions;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace VNEXT.CRM.Plugins.Plugins
{
    public class MasterDataValidationPlugin : IPlugin
    {
        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var tracing = (ITracingService)serviceProvider.GetService(typeof(ITracingService));
            var factory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = factory.CreateOrganizationService(context.UserId);

            string correlationId = context.CorrelationId.ToString();

            if (!context.InputParameters.Contains("Target") || !(context.InputParameters["Target"] is Entity target))
                return;

            try
            {
                switch (target.LogicalName)
                {
                    case "vn_product":
                        ValidateProduct(context, service, target, correlationId);
                        break;

                    case "account":
                        ValidateAccount(context, target, correlationId);
                        break;

                    case "contact":
                        ValidateContact(context, target, correlationId);
                        break;
                }
            }
            catch (InvalidPluginExecutionException)
            {
                throw;
            }
            catch (Exception ex)
            {
                tracing.Trace($"MasterDataValidationPlugin Error [{correlationId}]: {ex}");
                throw new InvalidPluginExecutionException($"[CRM009] Unexpected error in Master Data validation: {ex.Message}. CorrelationId: {correlationId}");
            }
        }

        private static void ValidateProduct(IPluginExecutionContext context, IOrganizationService service, Entity target, string correlationId)
        {
            Entity preImage = context.PreEntityImages.Contains("PreImage") ? context.PreEntityImages["PreImage"] : null;

            string sku = target.Contains("vn_sku")
                ? target.GetAttributeValue<string>("vn_sku")
                : preImage?.GetAttributeValue<string>("vn_sku");

            decimal? unitPrice = target.Contains("vn_unitprice")
                ? target.GetAttributeValue<Money>("vn_unitprice")?.Value
                : preImage?.GetAttributeValue<Money>("vn_unitprice")?.Value;

            // 1. التحقق من SKU عند الإنشاء أو التعديل
            if (target.Contains("vn_sku") || context.MessageName == "Create")
            {
                if (string.IsNullOrWhiteSpace(sku))
                    throw new InvalidPluginExecutionException($"[CRM008] Product SKU (vn_sku) is required. CorrelationId: {correlationId}");

                string trimmedSku = sku.Trim();
                if (trimmedSku.Length < 2 || trimmedSku.Length > 50 || !Regex.IsMatch(trimmedSku, @"^[A-Za-z0-9\-_]+$"))
                    throw new InvalidPluginExecutionException($"[CRM008] Product SKU must be 2–50 characters and contain only letters, numbers, '-' or '_'. CorrelationId: {correlationId}");

                // منع تكرار SKU بين المنتجات
                var dupQuery = new QueryExpression("vn_product")
                {
                    ColumnSet = new ColumnSet("vn_productid"),
                    TopCount = 1,
                    Criteria = new FilterExpression
                    {
                        Conditions =
                        {
                            new ConditionExpression("vn_sku", ConditionOperator.Equal, trimmedSku),
                            new ConditionExpression("vn_productid", ConditionOperator.NotEqual, target.Id)
                        }
                    }
                };

                if (service.RetrieveMultiple(dupQuery).Entities.Count > 0)
                    throw new InvalidPluginExecutionException($"[CRM008] A Product with SKU '{trimmedSku}' already exists. CorrelationId: {correlationId}");
            }

            // 2. التحقق من نطاق السعر (موجب وحتى 1,000,000)
            if (target.Contains("vn_unitprice") || context.MessageName == "Create")
            {
                if (!unitPrice.HasValue || unitPrice.Value <= 0m || unitPrice.Value > 1000000m)
                    throw new InvalidPluginExecutionException($"[CRM008] Product Unit Price must be greater than 0 and <= 1,000,000. CorrelationId: {correlationId}");
            }
        }

        private static void ValidateAccount(IPluginExecutionContext context, Entity target, string correlationId)
        {
            if (target.Contains("name") || context.MessageName == "Create")
            {
                string name = target.GetAttributeValue<string>("name");
                if (string.IsNullOrWhiteSpace(name))
                    throw new InvalidPluginExecutionException($"[CRM008] Account Name is required. CorrelationId: {correlationId}");
            }

            if (target.Contains("emailaddress1") && !string.IsNullOrWhiteSpace(target.GetAttributeValue<string>("emailaddress1")))
            {
                string email = target.GetAttributeValue<string>("emailaddress1").Trim();
                if (!Regex.IsMatch(email, @"^[^@\s]+@[^@\s]+\.[^@\s]+$"))
                    throw new InvalidPluginExecutionException($"[CRM008] Invalid email format on Account. CorrelationId: {correlationId}");
            }
        }

        private static void ValidateContact(IPluginExecutionContext context, Entity target, string correlationId)
        {
            if (target.Contains("emailaddress1") && !string.IsNullOrWhiteSpace(target.GetAttributeValue<string>("emailaddress1")))
            {
                string email = target.GetAttributeValue<string>("emailaddress1").Trim();
                if (!Regex.IsMatch(email, @"^[^@\s]+@[^@\s]+\.[^@\s]+$"))
                    throw new InvalidPluginExecutionException($"[CRM008] Invalid email format on Contact. CorrelationId: {correlationId}");
            }
        }
    }
}