"use client";

/** SettingsView — wizard content re-edit (brand/contact/links). */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, errText } from "@/lib/api-client";

export function SettingsView() {
  const [form, setForm] = React.useState({ brandName: "", brandCopyright: "", contactEmail: "", abuseEmail: "", forumUrl: "", telegramUrl: "" });
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  async function saveBrand() {
    setBusy(true);
    try {
      await api("POST", "/api/setup/step", { step: "brand", brandName: form.brandName || undefined, brandCopyright: form.brandCopyright || undefined });
      await api("POST", "/api/setup/step", { step: "contact", contactEmail: form.contactEmail || undefined });
      await api("POST", "/api/setup/step", { step: "abuse", abuseEmail: form.abuseEmail || undefined });
      toast.success("saved ✓");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }
  async function saveLinks() {
    setBusy(true);
    try {
      await api("POST", "/api/setup/step", { step: "telegram", forumUrl: form.forumUrl, telegramUrl: form.telegramUrl });
      toast.success("saved ✓");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
        <CardDescription>Wizard content re-edit. Secrets live in environment secrets — never here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="brandName" htmlFor="setName"><Input id="setName" value={form.brandName} onChange={set("brandName")} /></Field>
          <Field label="brandCopyright" htmlFor="setCopyright"><Input id="setCopyright" value={form.brandCopyright} onChange={set("brandCopyright")} /></Field>
          <Field label="contactEmail" htmlFor="setContact"><Input id="setContact" type="email" autoComplete="email" value={form.contactEmail} onChange={set("contactEmail")} /></Field>
          <Field label="abuseEmail" htmlFor="setAbuse"><Input id="setAbuse" type="email" autoComplete="email" value={form.abuseEmail} onChange={set("abuseEmail")} /></Field>
        </div>
        <Button variant="brand" disabled={busy} onClick={saveBrand}>Save brand/contact step</Button>
        <div className="space-y-3.5 border-t pt-4">
          <h3 className="text-[15px] font-semibold">Links</h3>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="forumUrl" htmlFor="setForum"><Input id="setForum" type="url" value={form.forumUrl} onChange={set("forumUrl")} placeholder="https://forum.example.com" /></Field>
            <Field label="telegramUrl" htmlFor="setTelegram"><Input id="setTelegram" type="url" value={form.telegramUrl} onChange={set("telegramUrl")} placeholder="https://t.me/example" /></Field>
          </div>
          <Button variant="brand" disabled={busy} onClick={saveLinks}>Save links step</Button>
        </div>
      </CardContent>
    </Card>
  );
}
