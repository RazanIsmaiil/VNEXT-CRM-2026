using System;
using System.Collections.Generic;
using Microsoft.Xrm.Sdk;

namespace VNEXT.CRM.Plugins.Plugins
{
    public class SalesGuardPlugin : IPlugin
    {
        // الحقول المحمية في الفرصة والتي لا يجوز تعديلها مباشرة إلا عبر Custom APIs
        private static readonly HashSet<string> ProtectedOpportunityFields = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "vn_estimatedamount",
            "vn_maxdiscount",
            "vn_commandsequence",
            "vn_currentapproval",
            "vn_approvalstatus",
            "vn_status"
        };

        // أسماء الـ Custom APIs المسموح لها بتعديل الكيانات المحمية
        private static readonly HashSet<string> AllowedParentMessages = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "vn_QualifyLead",
            "vn_ManageOpportunityStage",
            "vn_EditOpportunityLine",
            "vn_ManageApprovalRequest"
        };

        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var tracing = (ITracingService)serviceProvider.GetService(typeof(ITracingService));

            string correlationId = context.CorrelationId.ToString();

            // إذا كان الطلب قادماً من إحدى الـ Custom APIs المعتمدة، اسمح بالتنفيذ
            if (IsCalledFromAllowedCustomApi(context))
                return;

            string primaryEntity = context.PrimaryEntityName;
            string message = context.MessageName;

            try
            {
                if (string.Equals(primaryEntity, "vn_opportunityline", StringComparison.OrdinalIgnoreCase))
                {
                    // منع أي Create / Update / Delete مباشر على بنود الفرصة
                    throw new InvalidPluginExecutionException($"[CRM010] Direct {message} on Opportunity Line is not allowed. Use vn_EditOpportunityLine Custom API. CorrelationId: {correlationId}");
                }

                if (string.Equals(primaryEntity, "vn_approvalrequest", StringComparison.OrdinalIgnoreCase))
                {
                    // منع أي Create / Update / Delete مباشر على طلبات الموافقة
                    throw new InvalidPluginExecutionException($"[CRM010] Direct {message} on Approval Request is not allowed. Use vn_ManageApprovalRequest Custom API. CorrelationId: {correlationId}");
                }

                if (string.Equals(primaryEntity, "vn_opportunity", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(message, "Update", StringComparison.OrdinalIgnoreCase))
                {
                    if (context.InputParameters.Contains("Target") && context.InputParameters["Target"] is Entity target)
                    {
                        foreach (string field in target.Attributes.Keys)
                        {
                            if (ProtectedOpportunityFields.Contains(field))
                            {
                                throw new InvalidPluginExecutionException($"[CRM010] Direct modification of protected field '{field}' on Opportunity is not allowed. Use the approved Custom APIs. CorrelationId: {correlationId}");
                            }
                        }
                    }
                }
            }
            catch (InvalidPluginExecutionException)
            {
                throw;
            }
            catch (Exception ex)
            {
                tracing.Trace($"SalesGuardPlugin Error [{correlationId}]: {ex}");
                throw new InvalidPluginExecutionException($"[CRM009] Unexpected error in SalesGuardPlugin: {ex.Message}. CorrelationId: {correlationId}");
            }
        }

        private static bool IsCalledFromAllowedCustomApi(IPluginExecutionContext context)
        {
            var current = context.ParentContext;
            while (current != null)
            {
                if (!string.IsNullOrEmpty(current.MessageName) && AllowedParentMessages.Contains(current.MessageName))
                    return true;

                current = current.ParentContext;
            }
            return false;
        }
    }
}
