using System;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace VNEXT.CRM.Plugins.CustomAPIs
{
    public class ManageOpportunityStageApi : IPlugin
    {
        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var serviceFactory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = serviceFactory.CreateOrganizationService(context.UserId);

            if (!context.InputParameters.Contains("OpportunityId") || !(context.InputParameters["OpportunityId"] is Guid oppId) || oppId == Guid.Empty)
                throw new InvalidPluginExecutionException("OpportunityId is required.");

            string action = context.InputParameters.Contains("Action") ? context.InputParameters["Action"] as string : string.Empty;
            if (string.IsNullOrWhiteSpace(action))
                throw new InvalidPluginExecutionException("Action is required (AdvanceStage, CloseWon, or CloseLost).");

            Entity opp = service.Retrieve("vn_opportunity", oppId, new ColumnSet(
                "vn_stage", "vn_status", "vn_approvalstatus", "vn_estimatedamount", "vn_actualamount", "vn_lossreason"
            ));

            int currentStatus = opp.GetAttributeValue<OptionSetValue>("vn_status")?.Value ?? OpportunityStatus.Open;
            if (currentStatus != OpportunityStatus.Open)
                throw new InvalidPluginExecutionException("Cannot modify stage or close an opportunity that is already closed.");

            int currentStage = opp.GetAttributeValue<OptionSetValue>("vn_stage")?.Value ?? OpportunityStage.Qualify;
            int approvalStatus = opp.GetAttributeValue<OptionSetValue>("vn_approvalstatus")?.Value ?? OpportunityApprovalStatus.NotRequired;

            if (approvalStatus == OpportunityApprovalStatus.Pending)
                throw new InvalidPluginExecutionException("Action blocked: This opportunity has a pending discount/amount approval request.");

            Entity oppUpdate = new Entity("vn_opportunity", oppId);

            if (action.Equals("AdvanceStage", StringComparison.OrdinalIgnoreCase))
            {
                int nextStage;
                int nextProbability;

                switch (currentStage)
                {
                    case OpportunityStage.Qualify:
                        nextStage = OpportunityStage.Develop;
                        nextProbability = 40;
                        break;
                    case OpportunityStage.Develop:
                        EnsureHasOpportunityLines(service, oppId);
                        nextStage = OpportunityStage.Propose;
                        nextProbability = 60;
                        break;
                    case OpportunityStage.Propose:
                        nextStage = OpportunityStage.Negotiate;
                        nextProbability = 80;
                        break;
                    case OpportunityStage.Negotiate:
                        throw new InvalidPluginExecutionException("Opportunity is already in Negotiate stage. Use CloseWon or CloseLost to close.");
                    default:
                        throw new InvalidPluginExecutionException("Invalid current stage.");
                }

                oppUpdate["vn_stage"] = new OptionSetValue(nextStage);
                oppUpdate["vn_stageenteredon"] = DateTime.UtcNow;
                oppUpdate["vn_probability"] = nextProbability;
            }
            else if (action.Equals("CloseWon", StringComparison.OrdinalIgnoreCase))
            {
                EnsureHasOpportunityLines(service, oppId);

                if (approvalStatus == OpportunityApprovalStatus.Rejected)
                    throw new InvalidPluginExecutionException("Cannot close opportunity as Won while approval status is Rejected.");

                Money actualAmount = context.InputParameters.Contains("ActualAmount") && context.InputParameters["ActualAmount"] is Money m
                    ? m
                    : opp.GetAttributeValue<Money>("vn_estimatedamount");

                if (actualAmount == null || actualAmount.Value <= 0)
                    throw new InvalidPluginExecutionException("Actual Amount must be greater than zero to close as Won.");

                oppUpdate["vn_stage"] = new OptionSetValue(OpportunityStage.Closed);
                oppUpdate["vn_stageenteredon"] = DateTime.UtcNow;
                oppUpdate["vn_status"] = new OptionSetValue(OpportunityStatus.Won);
                oppUpdate["vn_actualamount"] = actualAmount;
                oppUpdate["vn_actualclosedate"] = DateTime.UtcNow;
                oppUpdate["vn_probability"] = 100;

                if (context.InputParameters.Contains("CloseComments") && context.InputParameters["CloseComments"] is string comments)
                    oppUpdate["vn_closecomments"] = comments;
            }
            else if (action.Equals("CloseLost", StringComparison.OrdinalIgnoreCase))
            {
                if (!context.InputParameters.Contains("LossReason") || !(context.InputParameters["LossReason"] is int lossReasonValue))
                    throw new InvalidPluginExecutionException("LossReason is required when closing an opportunity as Lost.");

                oppUpdate["vn_stage"] = new OptionSetValue(OpportunityStage.Closed);
                oppUpdate["vn_stageenteredon"] = DateTime.UtcNow;
                oppUpdate["vn_status"] = new OptionSetValue(OpportunityStatus.Lost);
                oppUpdate["vn_lossreason"] = new OptionSetValue(lossReasonValue);
                oppUpdate["vn_actualclosedate"] = DateTime.UtcNow;
                oppUpdate["vn_probability"] = 0;

                if (context.InputParameters.Contains("CloseComments") && context.InputParameters["CloseComments"] is string comments)
                    oppUpdate["vn_closecomments"] = comments;
            }
            else
            {
                throw new InvalidPluginExecutionException($"Unsupported action: {action}");
            }

            service.Update(oppUpdate);
            context.OutputParameters["Success"] = true;
        }

        private void EnsureHasOpportunityLines(IOrganizationService service, Guid oppId)
        {
            QueryExpression query = new QueryExpression("vn_opportunityline")
            {
                ColumnSet = new ColumnSet("vn_opportunitylineid"),
                TopCount = 1
            };
            query.Criteria.AddCondition("vn_opportunityid", ConditionOperator.Equal, oppId);

            if (service.RetrieveMultiple(query).Entities.Count == 0)
                throw new InvalidPluginExecutionException("At least one product line item is required before advancing or closing this opportunity.");
        }
    }
}