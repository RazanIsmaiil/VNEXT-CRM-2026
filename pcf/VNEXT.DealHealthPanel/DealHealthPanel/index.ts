import { IInputs, IOutputs } from "./generated/ManifestTypes";

type HealthStatus = "Healthy" | "At Risk" | "Closed" | "Data unavailable";

export class DealHealthPanel implements ComponentFramework.StandardControl<IInputs, IOutputs> {
    private container!: HTMLDivElement;
    private context!: ComponentFramework.Context<IInputs>;
    private timerId: number | null = null;

    public init(
        context: ComponentFramework.Context<IInputs>,
        notifyOutputChanged: () => void,
        state: ComponentFramework.Dictionary,
        container: HTMLDivElement
    ): void {
        this.context = context;
        this.container = container;
        this.container.classList.add("dhp-root");
        this.container.setAttribute("role", "region");
        this.container.setAttribute("aria-label", "Deal Health Panel");
        this.container.setAttribute("tabindex", "0");

        this.renderPanel();

        // إعادة الحساب بتوقيت UTC بحد أقصى مرة كل دقيقة (60,000 مللي ثانية)
        this.timerId = window.setInterval(() => {
            this.renderPanel();
        }, 60000);
    }

    public updateView(context: ComponentFramework.Context<IInputs>): void {
        this.context = context;
        this.renderPanel();
    }

    public getOutputs(): IOutputs {
        // مكوّن للقراءة فقط بالكامل — لا يعدّل أي حقل محفوظ
        return {};
    }

    public destroy(): void {
        if (this.timerId !== null) {
            window.clearInterval(this.timerId);
            this.timerId = null;
        }
    }

    private renderPanel(): void {
        const p = this.context.parameters;
        const stateCode = p.stateCode.raw;
        const lastProgress = p.lastProgressOn.raw;
        const expectedClose = p.expectedCloseDate.raw;
        const nextFollowup = p.nextFollowupDate.raw;
        const nextStep = p.nextStep.raw ?? "";

        const nowUtc = new Date();
        const todayUtcStart = Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth(), nowUtc.getUTCDate());

        let status: HealthStatus = "Healthy";
        const reasons: string[] = [];

        if (stateCode === 1) {
            status = "Closed";
            reasons.push("Deal is closed — no active risk flags.");
        } else if (!lastProgress || !expectedClose || !nextFollowup) {
            status = "Data unavailable";
            if (!expectedClose) reasons.push("Expected Close Date is missing.");
            if (!lastProgress) reasons.push("Last Progress On is missing.");
            if (!nextFollowup) reasons.push("Next Follow-up Date is missing.");
        } else {
            const expectedCloseUtc = Date.UTC(
                expectedClose.getUTCFullYear(),
                expectedClose.getUTCMonth(),
                expectedClose.getUTCDate()
            );
            const nextFollowupUtc = Date.UTC(
                nextFollowup.getUTCFullYear(),
                nextFollowup.getUTCMonth(),
                nextFollowup.getUTCDate()
            );
            const diffDays = (nowUtc.getTime() - lastProgress.getTime()) / (1000 * 60 * 60 * 24);

            if (expectedCloseUtc < todayUtcStart) {
                reasons.push(`Expected Close Date (${this.fmtDate(expectedClose)}) is before UTC Today.`);
            }
            if (diffDays > 14) {
                reasons.push(`No business progress for ${Math.floor(diffDays)} days (stale > 14 UTC days).`);
            }
            if (nextFollowupUtc < todayUtcStart) {
                reasons.push(`Next Follow-up Date (${this.fmtDate(nextFollowup)}) is before UTC Today.`);
            }

            status = reasons.length > 0 ? "At Risk" : "Healthy";
        }

        const badgeClass =
            status === "Healthy" ? "dhp-healthy" :
            status === "At Risk" ? "dhp-risk" :
            status === "Closed" ? "dhp-closed" : "dhp-unavailable";

        const reasonsHtml = reasons.length
            ? `<ul class="dhp-list">${reasons.map(r => `<li>${this.escapeHtml(r)}</li>`).join("")}</ul>`
            : `<p class="dhp-ok">All BR30 health checks passed.</p>`;

        this.container.innerHTML = `
            <div class="dhp-card ${badgeClass}" role="status" aria-live="polite">
                <div class="dhp-header">
                    <span class="dhp-label">Deal Health Status</span>
                    <span class="dhp-badge">${this.escapeHtml(status)}</span>
                </div>
                ${reasonsHtml}
                <div class="dhp-meta">
                    <div><strong>Expected Close (UTC):</strong> ${expectedClose ? this.fmtDate(expectedClose) : "—"}</div>
                    <div><strong>Last Progress (UTC):</strong> ${lastProgress ? this.fmtDateTime(lastProgress) : "—"}</div>
                    <div><strong>Next Follow-up (UTC):</strong> ${nextFollowup ? this.fmtDate(nextFollowup) : "—"}</div>
                    <div><strong>Next Step:</strong> ${nextStep ? this.escapeHtml(nextStep) : "—"}</div>
                    <div class="dhp-asof">Evaluated at: ${nowUtc.toISOString().replace("T", " ").slice(0, 16)} UTC</div>
                </div>
            </div>
        `;
    }

    private fmtDate(d: Date): string {
        return d.toISOString().slice(0, 10);
    }

    private fmtDateTime(d: Date): string {
        return `${d.toISOString().replace("T", " ").slice(0, 16)} UTC`;
    }

    private escapeHtml(str: string): string {
        return str
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }
}
