import { Fragment, type ReactNode } from "react";
import { create } from "zustand";
import { formatter, type Format, type Lang } from "../format";
import { recall, remember } from "../remember";
import { en, type Dict } from "./en";
import { ru } from "./ru";
import { uz } from "./uz";
import { zh } from "./zh";

export type { Dict, Lang };

export const DICTS: Record<Lang, Dict> = { en, ru, uz, zh };

export const LANGS: { value: Lang; label: string; short: string; tag: string }[] = [
  { value: "en", label: "English", short: "EN", tag: "en" },
  { value: "ru", label: "Русский", short: "RU", tag: "ru" },
  { value: "uz", label: "Oʻzbekcha", short: "UZ", tag: "uz-Latn" },
  { value: "zh", label: "简体中文", short: "中文", tag: "zh-Hans" },
];

const isLang = (v: unknown): v is Lang => typeof v === "string" && v in DICTS;

function firstLang(): Lang {
  const saved = recall<unknown>("lang", null);
  if (isLang(saved)) return saved;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const l = tag.slice(0, 2).toLowerCase();
    if (isLang(l)) return l;
  }
  return "en";
}

export const useLang = create<{ lang: Lang; setLang: (l: Lang) => void }>((set) => ({
  lang: firstLang(),
  setLang: (lang) => {
    remember("lang", lang);
    set({ lang });
  },
}));

export function applyLang(lang: Lang) {
  document.documentElement.lang = LANGS.find((l) => l.value === lang)!.tag;
}

export function useT(): { t: Dict; f: Format; lang: Lang } {
  const lang = useLang((s) => s.lang);
  return { t: DICTS[lang], f: formatter(lang), lang };
}

/** Fills {places} in a sentence with nodes, in whatever order the language wants them. */
export function Rich({ text, parts }: { text: string; parts: Record<string, ReactNode> }) {
  return text.split(/(\{\w+\})/).map((piece, i) => {
    const key = /^\{(\w+)\}$/.exec(piece)?.[1];
    return <Fragment key={i}>{key ? parts[key] : piece}</Fragment>;
  });
}

/** The same, as plain text. */
export const fill = (text: string, parts: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, k: string) => parts[k] ?? all);
