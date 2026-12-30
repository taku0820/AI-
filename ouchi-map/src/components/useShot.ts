import { useEffect, useState } from "react";
import { prepare, type Prepared } from "../lib/image";
import { getQuality } from "../lib/settings";
import { errorText } from "../lib/util";

type Result = { file: File; image: Prepared; url: string } | { file: File; error: string };

/** 撮った写真を圧縮して、確認用のURLと一緒に返す */
export function useShot(file: File | null) {
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!file) return;
    let url: string | null = null;
    let stopped = false;
    prepare(file, getQuality())
      .then((image) => {
        if (stopped) return;
        url = URL.createObjectURL(image.full);
        setResult({ file, image, url });
      })
      .catch((e: unknown) => !stopped && setResult({ file, error: errorText(e) }));
    return () => {
      stopped = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  const current = file && result?.file === file ? result : null;
  return {
    image: current && "image" in current ? current.image : null,
    url: current && "url" in current ? current.url : null,
    error: current && "error" in current ? current.error : null,
    busy: file !== null && !current,
  };
}
