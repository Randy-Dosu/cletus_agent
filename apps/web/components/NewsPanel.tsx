"use client";
import { useCallback, useEffect, useState } from "react";
import { NEWS_TOPICS, type Headline, type NewsTopic } from "@/lib/news";
import { usePrefs } from "@/components/Prefs";

interface NewsResponse {
  selectedTopics: NewsTopic[];
  rememberedTopics: NewsTopic[];
  effectiveTopics: NewsTopic[];
  headlines: Headline[];
  unavailable: boolean;
}

export function NewsPanel() {
  const { t, lang } = usePrefs();
  const [news, setNews] = useState<NewsResponse | null>(null);
  const [draft, setDraft] = useState<NewsTopic[]>([]);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/news", { cache: "no-store", signal });
      if (!response.ok) throw new Error("news unavailable");
      const data = await response.json() as NewsResponse;
      if (!signal?.aborted) {
        setNews(data);
        setDraft(data.selectedTopics);
      }
    } catch {
      if (!signal?.aborted) setError(t("news.loadError"));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function toggle(topic: NewsTopic) {
    setDraft((current) => current.includes(topic) ? current.filter((x) => x !== topic) : current.length < 5 ? [...current, topic] : current);
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/news", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ topics: draft }) });
      if (!response.ok) throw new Error("save failed");
      setEditing(false);
      setExpanded(false);
      await load();
    } catch {
      setError(t("news.saveError"));
    } finally { setSaving(false); }
  }

  const label = (topic: NewsTopic) => t(`news.topic.${topic}`);
  const stories = expanded ? news?.headlines : news?.headlines.slice(0, 4);

  return (
    <section className="news-panel" aria-label={t("news.title")}>
      <div className="row between news-head">
        <div>
          <h2>{t("news.title")}</h2>
          <p className="tiny muted">{t("news.source")}</p>
        </div>
        <button type="button" className="btn btn-sm" aria-expanded={editing} onClick={() => {
          if (editing) setDraft(news?.selectedTopics || []);
          setEditing(!editing);
        }}>{editing ? t("common.cancel") : t("news.customize")}</button>
      </div>

      {editing && (
        <div className="news-settings">
          <p className="small">{t("news.chooseTopics")}</p>
          <div className="news-topics" role="group" aria-label={t("news.chooseTopics")}>
            {NEWS_TOPICS.map((topic) => (
              <button key={topic} type="button" className={`news-topic${draft.includes(topic) ? " selected" : ""}`}
                aria-pressed={draft.includes(topic)} disabled={!draft.includes(topic) && draft.length >= 5} onClick={() => toggle(topic)}>{label(topic)}</button>
            ))}
          </div>
          <p className="tiny muted">{t("news.memoryHint")}</p>
          <button className="btn btn-primary btn-sm" type="button" onClick={save} disabled={saving}>{saving ? t("common.working") : t("common.save")}</button>
        </div>
      )}
      {error && <p role="alert" className="small" style={{ color: "var(--danger)" }}>{error} {!saving && <button type="button" className="btn-link" onClick={() => editing ? void save() : void load()}>{t("common.retry")}</button>}</p>}
      {news?.rememberedTopics.length ? <p className="tiny muted">{t("news.fromMemory", { topics: news.rememberedTopics.map(label).join(", ") })} <a href="/app/memory">{t("news.manageMemory")}</a></p> : null}
      {news && !editing && <p className="tiny muted">{t("news.interests", { topics: news.effectiveTopics.map(label).join(", ") })}</p>}
      {busy && !news ? <p role="status" className="small muted">{t("news.loading")}</p> : null}
      {news?.unavailable ? <div className="small muted">{t("news.unavailable")} <button type="button" className="btn-link" onClick={() => void load()}>{t("common.retry")}</button></div> : null}
      {news && !news.unavailable && !news.headlines.length ? <p className="small muted">{t("news.noStories")}</p> : null}
      {stories?.length ? (
        <div className="news-list">
          {stories.map((story) => (
            <article key={story.url} className="news-item">
              <a href={story.url} target="_blank" rel="noopener noreferrer" className="news-link">{story.title}</a>
              <div className="tiny muted">{story.source} · {label(story.topic)} · <time dateTime={story.publishedAt}>{new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(story.publishedAt))}</time></div>
            </article>
          ))}
          {(news?.headlines.length || 0) > 4 && <button type="button" className="btn-link small" onClick={() => setExpanded(!expanded)}>{expanded ? t("news.less") : t("news.more")}</button>}
        </div>
      ) : null}
    </section>
  );
}
