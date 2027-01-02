import { accounts, type Staff, type Device, type Invite } from "@/src/lib/access/accounts";
import { accessConfig } from "@/src/lib/access/config.mjs";
import { escape, postScript, screen } from "@/src/lib/access/screen";
import { adminSession, cookie, newToken, sessionCookie } from "@/src/lib/access/session";

export const dynamic = "force-dynamic";

const notice = '<p id="notice" role="alert" tabindex="-1"></p>';
const nameField = (label: string, value = "") =>
  `<label>${label}<input name="name" maxlength="40" value="${escape(value)}" required autocomplete="off"></label>`;
const date = (value: string) => new Date(value).toLocaleString("ja-JP", {
  timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short",
});

function action(type: string, label: string, message: string, id = "", fields = "", secondary = false) {
  const style = ["stop", "disable", "cancel"].includes(type) ? "stop" : secondary ? "secondary" : "";
  return `<form method="post" data-action="${type}" data-id="${id}" data-confirm="${escape(message)}">
    ${fields}<button class="${style}">${label}</button></form>`;
}

function staffRow(staff: Staff, devices: Device[], invites: Invite[]) {
  const name = escape(staff.name);
  const active = devices.filter(device => device.active).length;
  const status = staff.active ? `利用中 ${active}台・招待中 ${invites.length}件` : "利用停止中";
  return `<details data-staff="${staff.id}">
    <summary>${name} <small>${status}</small></summary>
    ${action("rename", "表示名を変更", staff.name + "さんの表示名を変更します。", "", nameField("表示名", staff.name), true)}
    ${staff.active ? `
      <h3>端末を追加</h3>
      ${action("issue", "登録リンクを発行", staff.name + "さんの端末を追加します。", "",
        nameField("端末名（例　スマホ、パソコン）"))}
      <h3>未使用の登録リンク</h3>
      ${invites.map(invite => `<div class="row">
        <strong>${escape(invite.name)}</strong><br><small>期限 ${date(invite.expires)}</small><br>
        ${action("reissue", "再発行", invite.name + "の元のリンクを無効にして、新しいリンクを発行します。", invite.id, "", true)}
        ${action("cancel", "取消", invite.name + "の登録リンクを取り消します。", invite.id)}
      </div>`).join("") || "<p>未使用のリンクはありません。</p>"}
      <h3>登録済みの端末</h3>
      ${devices.map(device => `<div class="row">
        <strong>${escape(device.name)}</strong> <small>${device.active ? "利用中" : "停止・期限切れ"}</small>
        <br><small>最終利用 ${date(device.lastSeen)}</small><br>
        ${device.active ? action("disable", "この端末を停止", device.name + "の利用を停止します。", device.id) : ""}
      </div>`).join("") || "<p>登録済みの端末はありません。</p>"}
      ${action("stop", "全端末を停止", staff.name + "さんの全端末と未使用のリンクを無効にします。再開後は新しいリンクが必要です。")}
    ` : action("resume", "利用を再開", staff.name + "さんの利用を再開します。新しいリンクを発行してください。")}
  </details>`;
}

function loginPage() {
  return screen("管理者ログイン", `<h1>管理者ログイン</h1>
    <section><form method="post">
      <label>管理用パスワード<input type="password" name="password" autocomplete="current-password" required></label>
      ${notice}<button>ログイン</button>
    </form></section>`, postScript + `
    document.querySelector("form").addEventListener("submit", async event => {
      event.preventDefault();
      const field = event.target.elements.password;
      const password = field.value;
      field.value = "";
      if ((await send({ action: "login", password }))?.ok) location.replace("/admin");
    });
  `);
}

export async function GET(request: Request) {
  try {
    const { origin } = accessConfig();
    if (!await adminSession(request.headers)) {
      const response = loginPage();
      if (!cookie(request.headers, "browser")) response.headers.append("Set-Cookie", sessionCookie("browser", newToken()));
      return response;
    }
    const { staff, devices, invites } = await accounts();
    return screen("スタッフ管理", `
      <header><h1>スタッフ管理</h1>${action("logout", "ログアウト", "管理画面を終了します。", "", "", true)}</header>
      ${notice}
      <section id="issued" hidden>
        <h2>登録リンクを発行しました</h2>
        <p>本人にだけ送ってください。発行から7日以内に1回使えます。</p>
        <label>登録リンク<input readonly autocomplete="off"></label>
        <button type="button" id="copy">リンクをコピー</button>
        <p role="status" id="copied"></p>
        <button type="button" id="done" class="secondary">一覧に戻る</button>
      </section>
      <div id="list">
        <section><h2>スタッフを追加</h2>
          ${action("add", "追加する", "スタッフを追加します。", "", nameField("表示名"))}
        </section>
        <h2>スタッフ一覧</h2>
        <p>名前を押すと端末の追加や利用停止ができます。</p>
        ${staff.map(person => staffRow(person, devices.filter(item => item.staff === person.id),
          invites.filter(item => item.staff === person.id))).join("") || "<p>スタッフを追加してください。</p>"}
      </div>`, postScript + `
      const issued = document.getElementById("issued");
      const link = issued.querySelector("input");
      const list = document.getElementById("list");
      const selected = document.querySelector('[data-staff="' + history.state?.staff + '"]');
      if (selected) selected.open = true;
      document.getElementById("copy").addEventListener("click", async () => {
        const status = document.getElementById("copied");
        link.select();
        try {
          await navigator.clipboard.writeText(link.value);
          status.textContent = "コピーしました。";
        } catch {
          status.textContent = "選択したリンクをコピーしてください。";
        }
      });
      document.getElementById("done").addEventListener("click", () => {
        link.value = "";
        location.reload();
      });
      document.addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.target;
        const { action, id, confirm: message } = form.dataset;
        const staff = form.closest("details")?.dataset.staff;
        const name = form.elements.name?.value.trim();
        if (!window.confirm(message + (name ? "\\n" + name : ""))) return;
        const result = await send({ action, id, staff, name });
        if (!result?.ok) return;
        history.replaceState({ staff }, "", "/admin");
        if (!result.token) {
          location.reload();
          return;
        }
        link.value = ${JSON.stringify(origin)} + "/register#" + result.token;
        list.hidden = true;
        issued.hidden = false;
        link.focus();
        link.select();
      });
    `);
  } catch {
    return screen("スタッフ管理", "<h1>スタッフ管理</h1><p>登録状況を確認できません。時間をおいてお試しください。</p>", "", 503);
  }
}
