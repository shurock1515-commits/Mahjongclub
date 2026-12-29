import { useEffect, useState } from "react";
import { db } from "./api";

type Report = {
  notice_id: string;
  title: string;
  created_at: string;
  total: number;
  accepted: number;
  failed: number;
  uncertain: number;
};

export function MailHistory({ busy }: { busy: boolean }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [status, setStatus] = useState("読み込み中…");
  useEffect(() => {
    if (busy || !db) return;
    let active = true;
    async function load() {
      const { data, error } = await db!.rpc("notice_mail_results");
      if (!active) return;
      if (error) {
        setStatus("配信履歴を取得できません。DBの追加設定をご確認ください。");
        return;
      }
      setReports(data ?? []);
      setStatus(data?.length ? "" : "送信予約はまだありません。");
    }
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [busy]);
  return (
    <section>
      <h2>メール配信履歴</h2>
      <p>
        直近20件。受付は Brevo が送信依頼を受け付けた件数です。受信箱への到達は
        Brevo のログで確認してください。
      </p>
      {status && <p role="status">{status}</p>}
      {reports.map((r) => (
        <article key={r.notice_id} className="warnings">
          <b>{r.title}</b>
          <br />
          <small>
            通知日時　
            {new Date(r.created_at).toLocaleString("ja-JP", {
              timeZone: "Asia/Tokyo",
            })}
          </small>
          <div>
            受付 {r.accepted}/{r.total} 件 ・ 失敗 {r.failed} 件
          </div>
          <div>処理中・結果未確認 {r.uncertain} 件</div>
        </article>
      ))}
    </section>
  );
}
