"use client";

import { useState } from "react";
import { CloudMediaImage } from "./cloud-media";
import { Button, Modal } from "./ui";

type DiaryPhoto = { id: string; path: string; caption: string };

export function DiaryPhotoGallery({ photos }: { photos: DiaryPhoto[] }) {
  const [selected, setSelected] = useState<DiaryPhoto | null>(null);
  if (!photos.length) return null;
  return <>
    <div className="diary-photo-grid">
      {photos.map((photo, index) => <button key={photo.id} type="button" className="diary-photo-thumb"
        aria-label={`Open work photo ${index + 1}${photo.caption ? `: ${photo.caption}` : ""}`}
        onClick={() => setSelected(photo)}>
        <CloudMediaImage path={photo.path} alt={photo.caption || `Work photo ${index + 1}`} />
        {photo.caption && <span>{photo.caption}</span>}
      </button>)}
    </div>
    {selected && <Modal open title="Photo of work done" description="Saved work photo." onClose={() => setSelected(null)} className="diary-photo-dialog">
      <CloudMediaImage path={selected.path} alt={selected.caption || "Work photo"} className="diary-photo-large" />
      {selected.caption && <p>{selected.caption}</p>}
      <div className="form-actions"><Button variant="secondary" onClick={() => setSelected(null)}>Close</Button></div>
    </Modal>}
  </>;
}
