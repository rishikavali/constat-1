"use client";

import { RecordAttachment } from "./record-attachment";

type DiaryPhoto = { id: string; path: string; caption: string };

export function DiaryPhotoGallery({ photos }: { photos: DiaryPhoto[] }) {
  if (!photos.length) return null;
  return <div className="diary-photo-grid">
    {photos.map((photo, index) => <RecordAttachment key={photo.id} path={photo.path} title="Photo of work done"
      caption={photo.caption} label={`Open work photo ${index + 1}${photo.caption ? `: ${photo.caption}` : ""}`} />)}
  </div>;
}
