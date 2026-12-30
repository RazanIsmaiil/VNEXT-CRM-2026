namespace VNEXT.CRM.Plugins.CustomAPIs
{
    public static class LeadStatus
    {
        public const int New = 100000000;
        public const int Contacted = 100000001;
        public const int Qualified = 100000002;
        public const int Disqualified = 100000003;
    }

    public static class OpportunityStage
    {
        public const int Qualify = 100000000;
        public const int Develop = 100000001;
        public const int Propose = 100000002;
        public const int Negotiate = 100000003;
        public const int Closed = 1000000004;
    }

    public static class OpportunityStatus
    {
        public const int Open = 100000000;
        public const int Won = 100000001;
        public const int Lost = 100000002;
    }

    public static class OpportunityApprovalStatus
    {
        public const int NotRequired = 100000000;
        public const int Pending = 100000001;
        public const int Approved = 100000002;
        public const int Rejected = 100000003;
    }

    public static class ApprovalRequestStatus
    {
        public const int Pending = 100000000;
        public const int Approved = 100000001;
        public const int Rejected = 100000002;
        public const int Superseded = 100000003;
        public const int Cancelled = 100000005;
    }

    public static class ApprovalReason
    {
        public const int DiscountThreshold = 100000000;
        public const int AmountThreshold = 100000001;
        public const int Both = 100000002;
    }
}