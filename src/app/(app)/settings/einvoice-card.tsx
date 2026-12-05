"use client";

import { useState } from "react";
import { Badge, Button, Card, CardContent, CardHeader, Field, Input, Select, Textarea, Tip, Toggle } from "@/components/ui";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/client";
import type { SettingsDTO } from "@/lib/types";

/** Settings → GST e-invoicing (IRN): for restaurants that must register bills to businesses on the IRP. */
export function EInvoiceCard({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { toast } = useApp();
  const [f, setF] = useState({
    enabled: settings.einvoiceEnabled,
    mode: settings.einvoiceMode || "manual",
    url: settings.einvoiceApiUrl ?? "https://einv-apisandbox.nic.in",
    clientId: settings.einvoiceClientId ?? "",
    secret: "",
    user: settings.einvoiceUsername ?? "",
    password: "",
    key: settings.einvoicePublicKey ?? "",
  });
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { einvoiceEnabled: f.enabled, einvoiceMode: f.mode };
      if (f.mode === "api") {
        Object.assign(body, { einvoiceApiUrl: f.url.trim(), einvoiceClientId: f.clientId.trim(), einvoiceUsername: f.user.trim(), einvoicePublicKey: f.key.trim() });
        if (f.secret) body.einvoiceClientSecret = f.secret.trim();
        if (f.password) body.einvoicePassword = f.password;
      }
      const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body });
      onSaved(r.settings);
      set({ secret: "", password: "" });
      toast("Saved");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            GST e-invoicing (IRN) {settings.einvoiceEnabled ? <Badge variant="success">On</Badge> : <Badge>Off</Badge>}
          </span>
        }
        description="Only if your turnover is above the e-invoicing limit (₹5 crore). Bills to customers with a GSTIN, and their credit notes, get an IRN and a signed QR code."
      />
      <CardContent className="space-y-4">
        <Toggle checked={f.enabled} onChange={(v) => set({ enabled: v })} label="Make e-invoices for bills to registered businesses" />
        {f.enabled && (
          <>
            <Field label="How IRNs are made">
              <Select aria-label="How IRNs are made" value={f.mode} onChange={(e) => set({ mode: e.target.value })}>
                <option value="manual">Upload on the e-invoice portal (download JSON here, bring the IRNs back)</option>
                <option value="api">Straight to the IRP with our own e-invoice API registration</option>
              </Select>
            </Field>
            {f.mode === "manual" ? (
              <Tip>
                For each business bill: ⋯ → “E-invoice (IRN)” → Download JSON, or Reports → GST e-invoices for all of a month. Upload the JSON on einvoice1.gst.gov.in
                (Bulk upload), then load the file the portal gives back — the IRN and QR code print on the bill.
              </Tip>
            ) : (
              <>
                <Tip tone="warning">
                  Register for API access on the e-invoice portal (API Registration → “Through own computer system”). The IRP only takes calls from IP addresses you
                  register with it, so this server needs a fixed address (for example Vercel Secure Compute); otherwise use the upload option.
                </Tip>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="API address" hint="Sandbox: https://einv-apisandbox.nic.in — production: the address in your API registration">
                    <Input value={f.url} onChange={(e) => set({ url: e.target.value })} />
                  </Field>
                  <Field label="Client ID">
                    <Input value={f.clientId} onChange={(e) => set({ clientId: e.target.value })} autoComplete="off" />
                  </Field>
                  <Field label="Client secret" hint={settings.einvoiceSecretsSet ? "Saved. Leave empty to keep it." : undefined}>
                    <Input type="password" value={f.secret} onChange={(e) => set({ secret: e.target.value })} autoComplete="off" placeholder={settings.einvoiceSecretsSet ? "••••••••" : ""} />
                  </Field>
                  <Field label="API user name">
                    <Input value={f.user} onChange={(e) => set({ user: e.target.value })} autoComplete="off" />
                  </Field>
                  <Field label="API password" hint={settings.einvoiceSecretsSet ? "Saved. Leave empty to keep it." : undefined}>
                    <Input type="password" value={f.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password" placeholder={settings.einvoiceSecretsSet ? "••••••••" : ""} />
                  </Field>
                  <Field label="IRP public key" hint="The public key file from the API portal (paste its text)" className="sm:col-span-2">
                    <Textarea rows={3} value={f.key} onChange={(e) => set({ key: e.target.value })} placeholder="-----BEGIN PUBLIC KEY-----" />
                  </Field>
                </div>
                {settings.einvoiceSignedIn && <p className="text-sm text-emerald-700">Signed in to the IRP.</p>}
              </>
            )}
            {(!settings.gstin || !settings.pincode || !settings.address) && (
              <Tip tone="warning">Fill in the restaurant&apos;s GSTIN, address and PIN code in Settings → Restaurant: they go on every e-invoice.</Tip>
            )}
          </>
        )}
        <Button onClick={save} loading={saving}>
          Save e-invoicing
        </Button>
      </CardContent>
    </Card>
  );
}
