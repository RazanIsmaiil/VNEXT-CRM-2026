# VNEXT Internship 2026 - B2B Sales CRM

## 1. Environment & Platform Readiness (M0)
* **Intern Account:** RazanIsmail@vnext119.onmicrosoft.com
* **Environment Name:** dev-test
* **Environment ID:** 7965ae8f-5705-e91a-b58a-20bc752b2d00
* **Organization ID:** a38cde9d-34ce-f111-be85-6045bd05051f
* **Unique Name:** unqa38cde9d34cef111be856045bd050
* **Environment URL:** https://org74868b67.crm.dynamics.com/
* **Environment Type & Region:** Prod Cluster (`dev-test`) / Geo: US
* **Expiry / Continuity Risk:** Active environment (Monitor license/environment status in Admin Center throughout the 13-week internship)
* **Base Currency Code:** `USD` (US Dollar — single environment base currency; foreign currency business values are rejected per Section 1.1)
* **Daily Clock Standard:** UTC (`Today` = current UTC date; scheduled reminders at `09:00 UTC`)
* **Solution Name:** `VNEXTInternshipCRM` (Publisher: `VNEXT`, Prefix: `vn`)

## 2. Fixed Business Policy Variables (Section 1.1)
* `vn_ApprovalAmount`: `50000` USD
* `vn_ApprovalDiscount`: `10` (%)
* `vn_MaxDiscount`: `30` (%)
* `vn_StaleDays`: `14` (days)
* `vn_EscalationDays`: `7` (days)

## 3. Feature & Entitlement Checklist
| Capability / Component | Status | Notes & Dependencies |
| :--- | :--- | :--- |
| Dataverse Custom Tables & Keys | Available | Verified in `dev-test` (`7965ae8f-5705-e91a-b58a-20bc752b2d00`) |
| C# Plug-ins & Custom APIs | Available | Synchronous execution required (`context.IsInTransaction`) |
| Power Automate (Cloud Flows) | Available | Requires Approvals connector & scoped Worker identity (`vn_AutomationWorkerId`) |
| PCF & Hosted Code Apps | Available | Requires PCF for model-driven apps enabled in Admin Center |
| Copilot Studio Agents | Pending Check | Verify Copilot Studio publishing entitlement before M6 |
| Power BI Service & RLS | Pending Check | Requires Pro/PPU workspace & Service Viewer test accounts before M7 |

## 4. High-Level Architecture & Data Flow
```text
[ Model-Driven App (UX) ]  <--->  [ Hosted Code App (Today/Qualify) ]
           │                                      │
           ▼                                      ▼
┌─────────────────────────────────────────────────────────────────┐
│             Dataverse & C# Server Trust Boundary                │
│  • Custom APIs: EXT10 (Qualify), EXT11 (Stage/Close),           │
│                 EXT12 (Lines/Pricing), EXT13 (Approvals)        │
│  • Plug-in Guards: PL01, PL02, PL03 (RowVersion Concurrency)    │
└──────────┬──────────────────────┬───────────────────────┬───────┘
           │                      │                       │
           ▼                      ▼                       ▼
[ Power Automate Flows ]  [ Copilot Studio Agents ]  [ Power BI (RLS) ]
 (WF00, WF01, WF02, WF04)    (Rep & Manager Agents)   (3-Fact Import Model)