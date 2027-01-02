import { randomBytes } from "node:crypto";

export function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// These screens run before the browser can request any staff assets.
export function screen(title: string, body: string, script: string, status = 200) {
  const nonce = randomBytes(18).toString("base64");
  return new Response(`<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style nonce="${nonce}">
*{box-sizing:border-box}
body{margin:0;color:#142b3c;background:#f7fbfc;font:17px/1.7 "Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif}
main{max-width:680px;margin:auto;padding:32px 18px 80px}
h1,h2,h3{color:#0b2742;margin:0 0 12px;line-height:1.5;overflow-wrap:anywhere}
h1{font-size:1.5em}h2{font-size:1.15em}h3{font-size:1em;margin-top:18px}
p{margin:10px 0}section,details{background:white;border:1px solid #d5e4e8;border-radius:16px;margin:16px 0;padding:18px}
summary{cursor:pointer;color:#0b2742;font-weight:bold;min-height:44px;overflow-wrap:anywhere}
label{font-weight:bold;display:block;margin:10px 0}
button,input,textarea{font:inherit;min-height:48px;border-radius:10px;padding:10px 14px}
input,textarea{width:100%;margin:6px 0;border:1px solid #abc4cd;color:#142b3c;background:white}
button{border:1px solid #006b78;background:#006b78;color:white;font-weight:bold;cursor:pointer;margin:6px 6px 6px 0}
button:disabled{opacity:.65;cursor:wait}
button.secondary{background:white;color:#006b78}
button.stop{background:white;color:#a23319;border-color:#a23319}
.delete-staff{border-top:1px solid #d5e4e8;margin-top:20px;padding-top:12px}
button.delete{background:#a23319;border-color:#a23319;color:white}
:focus-visible{outline:3px solid #f2a900;outline-offset:3px}
small,.muted{color:#486273;font-size:.92em}
.row{border-top:1px solid #d5e4e8;padding:10px 0;overflow-wrap:anywhere}
.row form{display:inline}
#notice{color:#a23319;font-weight:bold}
#issued{background:#edfafa;border-color:#008e9e}
#issued input{font:16px monospace}
#issued label[hidden]{display:none}
#issued textarea{display:block;resize:vertical;font-size:16px;font-weight:normal;overflow-wrap:anywhere}
#recipient{font-weight:bold;overflow-wrap:anywhere}
#copy{width:100%}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
</style></head><body><main>${body}</main>
<script nonce="${nonce}">${script}</script></body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export const postScript = `
  const notice = document.getElementById("notice");
  let busy = false;
  async function send(input) {
    if (busy) return;
    busy = true;
    notice.textContent = "";
    document.querySelectorAll("button").forEach(button => button.disabled = true);
    try {
      const response = await fetch("/api/access", {
        method: "POST", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
      });
      const result = await response.json();
      if (!response.ok) {
        notice.textContent = result.error;
        notice.focus();
        return;
      }
      return result;
    } catch {
      notice.textContent = "通信を確認してください。操作結果は画面を開き直して確認できます。";
      notice.focus();
    } finally {
      busy = false;
      document.querySelectorAll("button").forEach(button => button.disabled = false);
    }
  }
  addEventListener("pagehide", () => {
    document.querySelectorAll("input, textarea").forEach(field => field.value = "");
    document.body.hidden = true;
  });
  addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  });
`;
