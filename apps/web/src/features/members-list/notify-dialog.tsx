"use client";

import { useEffect, useState } from "react";
import { BULK_LIMIT } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { TextAreaField, TextField } from "../../components/ui/text-field";

/** In-app notification to the selected members who have the app (notify_members). Shows "Will reach N of M" first. */
export function NotifyDialog({ memberIds, onClose }: { memberIds: string[]; onClose: () => void }) {
  const ids = memberIds.slice(0, BULK_LIMIT);
  const [reach, setReach] = useState<{ total: number; reachable: number } | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ total: number; reached: number } | null>(null);
  const [isSending, setIsSending] = useState(false);

  const idsKey = ids.join(",");
  useEffect(() => {
    void getReceptionModule()
      .memberContacts.pushReach(idsKey.split(","))
      .then((r) => (r.isOk ? setReach(r.value) : setError(translateErrorCode(r.error.code))));
  }, [idsKey]);

  async function send() {
    setIsSending(true);
    setError(null);
    const r = await getReceptionModule().memberContacts.notify(ids, title.trim(), body.trim());
    setIsSending(false);
    if (r.isErr) {
      setError(translateErrorCode(r.error.code));
      return;
    }
    setResult(r.value);
  }

  return (
    <Card className="space-y-4" data-testid="notify-dialog">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">Notify {ids.length} member{ids.length === 1 ? "" : "s"}</h2>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {memberIds.length > BULK_LIMIT ? <p className="text-sm text-warning">Only the first {BULK_LIMIT} members are included.</p> : null}
      {result ? (
        <p className="text-sm font-medium text-success">
          Sent to {result.reached} of {result.total}. They see it in the app&apos;s notifications.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted" data-testid="notify-reach">
            {reach ? `Will reach ${reach.reachable} of ${reach.total}; the rest have no app.` : "Checking who has the app…"}
          </p>
          <TextField label="Title" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
          <TextAreaField label="Message" maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} />
          <Button isLoading={isSending} disabled={!title.trim() || !body.trim() || !reach || reach.reachable === 0} onClick={() => void send()}>
            Send notification
          </Button>
        </>
      )}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </Card>
  );
}
