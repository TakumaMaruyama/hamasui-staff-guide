import { useState } from "react";

import { classNames } from "@/src/lib/guide/dates";

export function ClassName({ onChange }: { onChange?: (name: string) => void }) {
  const [selected, setSelected] = useState("");
  const [custom, setCustom] = useState("");
  return <div className="guide-class">
    <label>クラス名（任意）
      <select value={selected} onChange={event => {
        setSelected(event.target.value);
        onChange?.(event.target.value === "その他" ? custom : event.target.value);
      }}>
        <option value="">指定なし</option>
        {classNames.map(name => <option key={name}>{name}</option>)}
        <option value="その他">その他（自由記述）</option>
      </select>
    </label>
    {selected === "その他" ?
      <label>クラス名を入力<input name="group" maxLength={40} required pattern=".*\S.*" value={custom} onChange={event => {
        setCustom(event.target.value);
        onChange?.(event.target.value);
      }} /></label> :
      <input type="hidden" name="group" value={selected} />}
  </div>;
}
