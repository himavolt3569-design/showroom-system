"use client";

import { useRouter } from "next/navigation";
import { PhotoPicker } from "@/components/photo-picker";
import type { Messages } from "@/lib/i18n";
import type { PhotoCredit } from "@/lib/photo-search";
import { chooseOnlinePhoto, removePhoto, searchOnlinePhotos, uploadPhoto, type PhotoResult } from "../../photo-actions";

// A category's photo (T8): every choice is saved at once.

const after = (result: PhotoResult, refresh: () => void) => {
  if (result.ok) refresh();
  return result.ok ? null : result.reason;
};

export function PhotoCard({ categoryId, name, query, photoUrl, credit, canEdit, text }: {
  categoryId: string; name: string; query: string; photoUrl: string | null; credit: PhotoCredit | null; canEdit: boolean;
  text: Messages["catalog"];
}) {
  const router = useRouter();
  const refresh = () => router.refresh();
  return (
    <PhotoPicker
      name={name}
      query={query}
      photoUrl={photoUrl}
      credit={credit}
      canEdit={canEdit}
      emptyText={text.noPhoto}
      text={text}
      handlers={{
        search: searchOnlinePhotos,
        choose: async (photo) => after(await chooseOnlinePhoto("categories", categoryId, photo.id), refresh),
        upload: async (file) => {
          const form = new FormData();
          form.set("photo", file);
          return after(await uploadPhoto("categories", categoryId, form), refresh);
        },
        remove: async () => after(await removePhoto("categories", categoryId), refresh),
      }}
    />
  );
}
