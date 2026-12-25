"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Avatar } from "../../components/ui/avatar";
import { Button } from "../../components/ui/button";
import { getChallengesModule } from "../../lib/composition-root";
import { shrinkPhoto } from "./shrink-photo";

/** The signed-in member's photo: add, change or remove it. */
export function MyPhoto({ name }: { name: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  /** Undefined until the first load has finished. */
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getChallengesModule()
      .memberPhotos.getOwn()
      .then((result) => setPhoto(result.isOk ? result.value : null));
  }, []);

  async function save(image: string | null) {
    const result = await getChallengesModule().memberPhotos.setOwn(image);
    if (result.isErr) setError(result.error.message);
    else setPhoto(image);
  }

  async function handlePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Lets the same picture be picked again after an error.
    event.target.value = "";
    if (!file) return;
    setError(null);
    setIsBusy(true);
    const image = await shrinkPhoto(file).catch(() => null);
    if (image) await save(image);
    else setError("This picture could not be opened. Try a JPG or PNG.");
    setIsBusy(false);
  }

  async function handleRemove() {
    setError(null);
    setIsBusy(true);
    await save(null);
    setIsBusy(false);
  }

  return (
    <div className="flex items-center gap-4" data-testid="my-photo">
      <Avatar name={name} photo={photo ?? null} size="lg" />
      <div>
        <input ref={input} type="file" accept="image/*" className="hidden" aria-label="Your photo" onChange={(e) => void handlePick(e)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" isLoading={isBusy} disabled={photo === undefined} onClick={() => input.current?.click()}>
            {photo ? "Change photo" : "Add your photo"}
          </Button>
          {photo ? (
            <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => void handleRemove()}>
              Remove
            </Button>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-muted">Shown to the 9th Round team and on the gym&apos;s competition screen.</p>
        {error ? <p className="mt-1 text-sm text-danger" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
