"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Images } from "lucide-react";
import { AttachmentViewer, RecordAttachment } from "./record-attachment";
import { Button } from "./ui";

type DiaryPhoto = { id: string; path: string; caption: string };

const previewCount = 3;

export function DiaryPhotoGallery({ photos, compact = false }: { photos: DiaryPhoto[]; compact?: boolean }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activePhoto = activeIndex === null ? undefined : photos[activeIndex];
  const visiblePhotos = compact ? photos.slice(0, previewCount) : photos;
  if (!photos.length) return null;
  return <>
    <div className={compact ? "diary-photo-grid diary-photo-grid--compact" : "diary-photo-grid"}>
      {visiblePhotos.map((photo, index) => <RecordAttachment key={photo.id} path={photo.path} title="Photo of work done"
        caption={photo.caption} label={`Open work photo ${index + 1}${photo.caption ? `: ${photo.caption}` : ""}`}
        onOpen={compact ? () => setActiveIndex(index) : undefined} />)}
      {compact && photos.length > previewCount && <button type="button" className="diary-photo-thumb diary-photo-more"
        onClick={event => { event.currentTarget.focus({ preventScroll: true }); setActiveIndex(previewCount); }}>
        <Images size={18} aria-hidden="true" /> <span>+{photos.length - previewCount} more</span>
      </button>}
    </div>
    {activePhoto && activeIndex !== null && <AttachmentViewer path={activePhoto.path} title="Photo of work done"
      caption={activePhoto.caption} onClose={() => setActiveIndex(null)}
      navigation={<div className="diary-gallery-navigation" role="group" aria-label="Photo navigation">
        <Button variant="secondary" aria-label="Previous photo" aria-disabled={activeIndex === 0}
          onClick={() => setActiveIndex(Math.max(0, activeIndex - 1))}><ChevronLeft size={16} aria-hidden="true" /></Button>
        <span role="status">Photo {activeIndex + 1} of {photos.length}</span>
        <Button variant="secondary" aria-label="Next photo" aria-disabled={activeIndex === photos.length - 1}
          onClick={() => setActiveIndex(Math.min(photos.length - 1, activeIndex + 1))}><ChevronRight size={16} aria-hidden="true" /></Button>
      </div>} />}
  </>;
}
