using System;
using System.Collections.Generic;
using Microsoft.Xrm.Sdk;

namespace VNEXT.CRM.Plugins.Plugins
{
    public class NativeActivityHistoryPlugin : IPlugin
    {
        private static readonly HashSet<string> TrackedEntities = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "vn_opportunity",
            "vn_approvalrequest",
            "vn_lead"
        };

        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var tracing = (ITracingService)serviceProvider.GetService(typeof(ITracingService));
            var factory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = factory.CreateOrganizationService(context.UserId);

            string correlationId = context.CorrelationId.ToString();
            string entityName = context.PrimaryEntityName;
            string message = context.MessageName;

            // منع التكرار اللانهائي
            if (context.Depth > 2)
                return;

            if (string.IsNullOrEmpty(entityName) || !TrackedEntities.Contains(entityName))
                return;

            try
            {
                Guid recordId = context.PrimaryEntityId;
                if (recordId == Guid.Empty &&
                    context.InputParameters.Contains("Target") &&
                    context.InputParameters["Target"] is Entity target)
                {
                    recordId = target.Id;
                }

                if (recordId == Guid.Empty)
                    return;

                string subject = $"[History] {message} on {entityName}";
                string description = BuildDescription(context, entityName, message, correlationId);

                var activityTask = new Entity("task")
                {
                    ["subject"] = subject,
                    ["description"] = description,
                    ["regardingobjectid"] = new EntityReference(entityName, recordId),
                    ["scheduledend"] = DateTime.UtcNow
                };

                service.Create(activityTask);
                tracing.Trace($"NativeActivityHistoryPlugin: Logged {subject} for {recordId} [{correlationId}]");
            }
            catch (InvalidPluginExecutionException)
            {
                throw;
            }
            catch (Exception ex)
            {
                tracing.Trace($"NativeActivityHistoryPlugin Error [{correlationId}]: {ex}");
                throw new InvalidPluginExecutionException($"[CRM009] Unexpected error in NativeActivityHistoryPlugin: {ex.Message}. CorrelationId: {correlationId}");
            }
        }

        private static string BuildDescription(IPluginExecutionContext context, string entityName, string message, string correlationId)
        {
            string changedFields = "N/A";

            if (context.InputParameters.Contains("Target") && context.InputParameters["Target"] is Entity target && target.Attributes.Count > 0)
            {
                changedFields = string.Join(", ", target.Attributes.Keys);
            }

            return $"Entity: {entityName}\n" +
                   $"Action: {message}\n" +
                   $"UserId: {context.UserId}\n" +
                   $"Timestamp (UTC): {DateTime.UtcNow:yyyy-MM-dd HH:mm:ss}\n" +
                   $"Changed Fields: {changedFields}\n" +
                   $"CorrelationId: {correlationId}";
        }
    }
}
