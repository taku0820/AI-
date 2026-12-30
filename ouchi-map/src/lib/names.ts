/** 「はさみ、のり 、電池」を1つずつに分ける。同じ名前は1つにまとめる */
export const splitNames = (text: string): string[] => [
  ...new Set(
    text
      .split(/[、,，\n]/)
      .map((s) => s.trim().slice(0, 100))
      .filter(Boolean),
  ),
];
