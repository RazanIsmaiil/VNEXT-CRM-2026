using System;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace VNEXT.CRM.Plugins.CustomAPIs
{
    public class QualifyLeadApi : IPlugin
    {
        public void Execute(IServiceProvider serviceProvider)
        {
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var serviceFactory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = serviceFactory.CreateOrganizationService(context.UserId);

            // 1. التحقق من المدخلات
            if (!context.InputParameters.Contains("LeadId") || !(context.InputParameters["LeadId"] is Guid leadId) || leadId == Guid.Empty)
                throw new InvalidPluginExecutionException("LeadId is required.");

            bool createAccount = !context.InputParameters.Contains("CreateAccount") || (bool)context.InputParameters["CreateAccount"];
            bool createContact = !context.InputParameters.Contains("CreateContact") || (bool)context.InputParameters["CreateContact"];
            bool createOpportunity = !context.InputParameters.Contains("CreateOpportunity") || (bool)context.InputParameters["CreateOpportunity"];

            // 2. جلب بيانات العميل المحتمل
            Entity lead = service.Retrieve("vn_lead", leadId, new ColumnSet(
                "vn_topic", "vn_companyname", "vn_firstname", "vn_lastname",
                "vn_jobtitle", "vn_email", "vn_phone", "vn_estimatedbudget",
                "vn_leadstatus", "vn_qualificationkey"
            ));

            OptionSetValue currentStatus = lead.GetAttributeValue<OptionSetValue>("vn_leadstatus");
            if (currentStatus != null && currentStatus.Value == LeadStatus.Qualified)
                throw new InvalidPluginExecutionException("This lead has already been qualified.");

            if (currentStatus != null && currentStatus.Value == LeadStatus.Disqualified)
                throw new InvalidPluginExecutionException("Cannot qualify a disqualified lead.");

            Guid accountId = Guid.Empty;
            Guid contactId = Guid.Empty;
            Guid opportunityId = Guid.Empty;

            string companyName = lead.GetAttributeValue<string>("vn_companyname");
            string topic = lead.GetAttributeValue<string>("vn_topic");
            string firstName = lead.GetAttributeValue<string>("vn_firstname");
            string lastName = lead.GetAttributeValue<string>("vn_lastname");
            string email = lead.GetAttributeValue<string>("vn_email");
            string phone = lead.GetAttributeValue<string>("vn_phone");

            // 3. إنشاء الحساب (Account)
            if (createAccount)
            {
                Entity account = new Entity("account");
                account["name"] = !string.IsNullOrWhiteSpace(companyName) ? companyName : topic;
                if (!string.IsNullOrWhiteSpace(phone)) account["telephone1"] = phone;
                accountId = service.Create(account);
            }

            // 4. إنشاء جهة الاتصال (Contact)
            if (createContact)
            {
                Entity contact = new Entity("contact");
                if (!string.IsNullOrWhiteSpace(firstName)) contact["firstname"] = firstName;
                contact["lastname"] = !string.IsNullOrWhiteSpace(lastName) ? lastName : (!string.IsNullOrWhiteSpace(firstName) ? firstName : topic);
                if (!string.IsNullOrWhiteSpace(email)) contact["emailaddress1"] = email;
                if (!string.IsNullOrWhiteSpace(phone)) contact["telephone1"] = phone;
                if (lead.Contains("vn_jobtitle")) contact["jobtitle"] = lead.GetAttributeValue<string>("vn_jobtitle");
                if (accountId != Guid.Empty)
                    contact["parentcustomerid"] = new EntityReference("account", accountId);

                contactId = service.Create(contact);
            }

            // 5. إنشاء الصفقة (Opportunity)
            if (createOpportunity)
            {
                Entity opportunity = new Entity("vn_opportunity");
                opportunity["vn_topic"] = !string.IsNullOrWhiteSpace(topic) ? topic : (companyName + " - Opportunity");
                opportunity["vn_originatingleadid"] = new EntityReference("vn_lead", leadId);
                opportunity["vn_stage"] = new OptionSetValue(OpportunityStage.Qualify);
                opportunity["vn_stageenteredon"] = DateTime.UtcNow;
                opportunity["vn_status"] = new OptionSetValue(OpportunityStatus.Open);
                opportunity["vn_approvalstatus"] = new OptionSetValue(OpportunityApprovalStatus.NotRequired);
                opportunity["vn_probability"] = 20;

                if (accountId != Guid.Empty)
                    opportunity["vn_accountid"] = new EntityReference("account", accountId);
                if (contactId != Guid.Empty)
                    opportunity["vn_primarycontactid"] = new EntityReference("contact", contactId);
                if (lead.Contains("vn_estimatedbudget") && lead["vn_estimatedbudget"] != null)
                    opportunity["vn_estimatedamount"] = lead.GetAttributeValue<Money>("vn_estimatedbudget");

                opportunityId = service.Create(opportunity);
            }

            // 6. تحديث العميل المحتمل وحفظ روابط السجلات المؤهلة
            Entity leadUpdate = new Entity("vn_lead", leadId);
            leadUpdate["vn_leadstatus"] = new OptionSetValue(LeadStatus.Qualified);
            leadUpdate["vn_qualifiedon"] = DateTime.UtcNow;
            if (string.IsNullOrWhiteSpace(lead.GetAttributeValue<string>("vn_qualificationkey")))
                leadUpdate["vn_qualificationkey"] = "QUAL-" + leadId.ToString("N").Substring(0, 8).ToUpper();

            if (accountId != Guid.Empty)
                leadUpdate["vn_qualifiedaccountid"] = new EntityReference("account", accountId);
            if (contactId != Guid.Empty)
                leadUpdate["vn_qualifiedcontactid"] = new EntityReference("contact", contactId);
            if (opportunityId != Guid.Empty)
                leadUpdate["vn_qualifiedopportunityid"] = new EntityReference("vn_opportunity", opportunityId);

            service.Update(leadUpdate);

            // 7. إرجاع المخرجات
            context.OutputParameters["AccountId"] = accountId;
            context.OutputParameters["ContactId"] = contactId;
            context.OutputParameters["OpportunityId"] = opportunityId;
        }
    }
}