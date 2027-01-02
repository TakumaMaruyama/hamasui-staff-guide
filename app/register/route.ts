import { postScript, screen } from "@/src/lib/access/screen";
import { accessConfig } from "@/src/lib/access/config.mjs";

export const dynamic = "force-dynamic";

export function GET() {
  accessConfig();
  return screen("端末の登録", `
    <h1>端末の登録</h1>
    <section>
      <p>この端末の、このブラウザでスタッフガイドを使えるようにします。</p>
      <p>スマホとパソコンでは、それぞれ別の登録リンクが必要です。</p>
      <p id="notice" role="alert" tabindex="-1"></p>
      <button type="button" id="register" hidden>この端末を登録する</button>
    </section>`, postScript + `
    let token = location.hash.slice(1);
    history.replaceState(null, "", "/register");
    const button = document.getElementById("register");
    if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) {
      notice.textContent = "管理者から届いた登録リンクを、このブラウザで開いてください。";
    } else {
      button.hidden = false;
      button.addEventListener("click", async () => {
        const result = await send({ action: "register", token });
        if (result?.ok) {
          token = "";
          location.replace("/");
        }
      });
    }
  `);
}
