using System;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace VNEXT.CRM.Plugins.CustomAPIs
{
    public class ManageApprovalRequestApi : IPlugin
    {
        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var serviceFactory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = serviceFactory.CreateOrganizationService(context.UserId);

            string decision = context.InputParameters.Contains("Decision") ? context.InputParameters["Decision"] as string : string.Empty;
            if (string.IsNullOrWhiteSpace(decision))
                throw new InvalidPluginExecutionException("Decision is required (Submit, Approve, Reject, or Cancel).");

            if (decision.Equals("Submit", StringComparison.OrdinalIgnoreCase))
            {
                if (!context.InputParameters.Contains("OpportunityId") || !(context.InputParameters["OpportunityId"] is Guid oppId) || oppId == Guid.Empty)
                    throw new InvalidPluginExecutionException("OpportunityId is required to submit an approval request.");

                Entity opp = service.Retrieve("vn_opportunity", oppId, new ColumnSet(
                    "vn_topic", "vn_estimatedamount", "vn_maxdiscount", "vn_approvalstatus"
                ));

                int currentApproval = opp.GetAttributeValue<OptionSetValue>("vn_approvalstatus")?.Value ?? OpportunityApprovalStatus.NotRequired;
                if (currentApproval == OpportunityApprovalStatus.Pending)
                    throw new InvalidPluginExecutionException("An approval request is already pending for this opportunity.");

                decimal maxDiscount = opp.GetAttributeValue<decimal>("vn_maxdiscount");
                Money total = opp.GetAttributeValue<Money>("vn_estimatedamount") ?? new Money(0);

                int reason = ApprovalReason.DiscountThreshold;
                if (maxDiscount > 15m && total.Value > 50000m) reason = ApprovalReason.Both;
                else if (total.Value > 50000m) reason = ApprovalReason.AmountThreshold;

                Entity req = new Entity("vn_approvalrequest");
                req["vn_title"] = "Approval: " + (opp.GetAttributeValue<string>("vn_topic") ?? "Opportunity");
                req["vn_opportunityid"] = new EntityReference("vn_opportunity", oppId);
                req["vn_requestedbyid"] = new EntityReference("systemuser", context.UserId);
                req["vn_submittedon"] = DateTime.UtcNow;
                req["vn_requeststatus"] = new OptionSetValue(ApprovalRequestStatus.Pending);
                req["vn_approvalreason"] = new OptionSetValue(reason);
                req["vn_maxdiscount"] = maxDiscount;
                req["vn_total"] = total;

                Guid requestId = service.Create(req);

                Entity oppUpdate = new Entity("vn_opportunity", oppId);
                oppUpdate["vn_approvalstatus"] = new OptionSetValue(OpportunityApprovalStatus.Pending);
                oppUpdate["vn_currentapproval"] = new EntityReference("vn_approvalrequest", requestId);
                service.Update(oppUpdate);

                context.OutputParameters["ApprovalRequestId"] = requestId;
            }
            else
            {
                if (!context.InputParameters.Contains("ApprovalRequestId") || !(context.InputParameters["ApprovalRequestId"] is Guid reqId) || reqId == Guid.Empty)
                    throw new InvalidPluginExecutionException("ApprovalRequestId is required.");

                Entity req = service.Retrieve("vn_approvalrequest", reqId, new ColumnSet("vn_opportunityid", "vn_requeststatus"));
                int reqStatus = req.GetAttributeValue<OptionSetValue>("vn_requeststatus")?.Value ?? ApprovalRequestStatus.Pending;

                if (reqStatus != ApprovalRequestStatus.Pending)
                    throw new InvalidPluginExecutionException("Only Pending approval requests can be processed.");

                EntityReference oppRef = req.GetAttributeValue<EntityReference>("vn_opportunityid");
                string notes = context.InputParameters.Contains("DecisionNotes") ? context.InputParameters["DecisionNotes"] as string : string.Empty;

                Entity reqUpdate = new Entity("vn_approvalrequest", reqId);
                Entity oppUpdate = new Entity("vn_opportunity", oppRef.Id);

                if (decision.Equals("Approve", StringComparison.OrdinalIgnoreCase))
                {
                    reqUpdate["vn_requeststatus"] = new OptionSetValue(ApprovalRequestStatus.Approved);
                    reqUpdate["vn_responder"] = new EntityReference("systemuser", context.UserId);
                    reqUpdate["vn_respondedon"] = DateTime.UtcNow;
                    if (!string.IsNullOrWhiteSpace(notes)) reqUpdate["vn_decisionnotes"] = notes;

                    oppUpdate["vn_approvalstatus"] = new OptionSetValue(OpportunityApprovalStatus.Approved);
                }
                else if (decision.Equals("Reject", StringComparison.OrdinalIgnoreCase))
                {
                    if (string.IsNullOrWhiteSpace(notes))
                        throw new InvalidPluginExecutionException("DecisionNotes are required when rejecting an approval request.");

                    reqUpdate["vn_requeststatus"] = new OptionSetValue(ApprovalRequestStatus.Rejected);
                    reqUpdate["vn_responder"] = new EntityReference("systemuser", context.UserId);
                    reqUpdate["vn_respondedon"] = DateTime.UtcNow;
                    reqUpdate["vn_decisionnotes"] = notes;

                    oppUpdate["vn_approvalstatus"] = new OptionSetValue(OpportunityApprovalStatus.Rejected);
                }
                else if (decision.Equals("Cancel", StringComparison.OrdinalIgnoreCase))
                {
                    reqUpdate["vn_requeststatus"] = new OptionSetValue(ApprovalRequestStatus.Cancelled);
                    reqUpdate["vn_respondedon"] = DateTime.UtcNow;

                    oppUpdate["vn_approvalstatus"] = new OptionSetValue(OpportunityApprovalStatus.NotRequired);
                }
                else
                {
                    throw new InvalidPluginExecutionException($"Unsupported decision: {decision}");
                }

                service.Update(reqUpdate);
                service.Update(oppUpdate);
                context.OutputParameters["ApprovalRequestId"] = reqId;
            }
        }
    }
}