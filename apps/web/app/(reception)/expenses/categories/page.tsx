"use client";

import { useCallback, useEffect, useState } from "react";
import type { ExpenseCategoryItem } from "@9thround/reception";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { TextField } from "../../../../src/components/ui/text-field";
import { SkeletonCardRow } from "../../../../src/components/ui/loading-skeleton";
import { ExpensesTabs, NoAccess, useExpenseAccess } from "../../../../src/features/expenses/shared";

/** Categories are never deleted: deactivating hides them from new expenses; old expenses keep their category. */
export default function ExpenseCategoriesPage() {
  const access = useExpenseAccess();
  const [items, setItems] = useState<ExpenseCategoryItem[] | null>(null);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await getReceptionModule().expenses.listCategories(true);
    if (r.isOk) setItems(r.value);
  }, []);
  useEffect(() => { if (access.manageCategories) void load(); }, [access.manageCategories, load]);

  async function act(p: Promise<{ isOk: boolean; error?: { code: string; message: string } }>, done: string) {
    setBusy(true); setMessage(null);
    const r = await p;
    setBusy(false);
    if (!r.isOk) { setMessage({ ok: false, text: r.error?.code === "EXPENSE_INVALID" ? r.error.message : translateErrorCode(r.error?.code ?? "") }); return false; }
    setMessage({ ok: true, text: done }); await load(); return true;
  }

  if (access.loading) return <SkeletonCardRow count={2} />;
  if (!access.manageCategories) return <NoAccess message="Only administrators with the 'manage expense categories' permission can change categories." />;
  return (
    <div className="space-y-5">
      <PageHeader title="Expense Categories" subtitle="Add, rename or deactivate categories. Old expenses always keep their category." />
      <ExpensesTabs access={access} />
      {message ? <p className={`rounded-lg px-4 py-2 text-sm ${message.ok ? "bg-success/10 text-success" : "bg-danger/10 text-red-400"}`}>{message.text}</p> : null}
      <Card className="flex flex-wrap items-end gap-3">
        <div className="min-w-[16rem] flex-1"><TextField label="New category" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Security Guard" /></div>
        <Button disabled={busy || !newName.trim()} isLoading={busy}
          onClick={() => void act(getReceptionModule().expenses.saveCategory(null, newName), "Category added.").then((ok) => ok && setNewName(""))}>Add Category</Button>
      </Card>
      <Card>
        {items === null ? <SkeletonCardRow count={2} /> : (
          <ul className="divide-y divide-white/5" data-testid="categories-list">
            {items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                {editingId === c.id ? (
                  <div className="flex flex-1 flex-wrap items-end gap-2">
                    <div className="min-w-[14rem] flex-1"><TextField label="Category name" value={editName} onChange={(e) => setEditName(e.target.value)} /></div>
                    <Button disabled={busy || !editName.trim()} onClick={() => void act(getReceptionModule().expenses.saveCategory(c.id, editName), "Category renamed.").then((ok) => ok && setEditingId(null))}>Save</Button>
                    <Button variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3">
                      <span className={c.isActive ? "text-ink" : "text-muted line-through"}>{c.name}</span>
                      <StatusBadge label={c.isActive ? "Active" : "Inactive"} tone={c.isActive ? "success" : "neutral"} />
                    </div>
                    <div className="flex gap-2">
                      <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => { setEditingId(c.id); setEditName(c.name); }} disabled={busy}>Rename</Button>
                      <Button variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={busy}
                        onClick={() => void act(getReceptionModule().expenses.setCategoryActive(c.id, !c.isActive), c.isActive ? "Category deactivated." : "Category activated.")}>
                        {c.isActive ? "Deactivate" : "Activate"}
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
