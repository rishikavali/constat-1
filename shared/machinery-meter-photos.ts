export const meterPhotoLabels = {
  openingPhoto: "Opening meter photo",
  closingPhoto: "Closing meter photo",
} as const;

export type MeterPhotoSlot = keyof typeof meterPhotoLabels;
export const meterPhotoSlots = Object.keys(meterPhotoLabels) as MeterPhotoSlot[];
export type MeterPhotos = Partial<Record<MeterPhotoSlot, string>>;
