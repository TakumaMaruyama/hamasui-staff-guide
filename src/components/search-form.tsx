"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ManualLoading } from "./manual-loading";

type SearchFormProps = {
  defaultValue?: string;
  compact?: boolean;
};

export function SearchForm({ defaultValue = "", compact = false }: SearchFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <form
      action="/search"
      onSubmit={event => {
        event.preventDefault();
        const query = new FormData(event.currentTarget).get("q");
        startTransition(() => router.push("/search?q=" + encodeURIComponent(String(query ?? ""))));
        try { sessionStorage.setItem("hamasui:search", String(query ?? "").slice(0, 120)); }
        catch { /* Manual search remains available. */ }
      }}
      className={compact ? "search-form search-form--compact" : "search-form"}
      role="search"
    >
      <label htmlFor={compact ? "header-search" : "manual-search"}>
        子どもの様子・業務から探す
      </label>
      <div className="search-form__row">
        <span className="guide-icon guide-icon--search" aria-hidden="true" />
        <input
          id={compact ? "header-search" : "manual-search"}
          type="search"
          name="q"
          maxLength={120}
          defaultValue={defaultValue}
          placeholder="例：息継ぎ、顔つけが怖い"
        />
        <button type="submit">検索</button>
      </div>
      {pending && <ManualLoading />}
    </form>
  );
}
