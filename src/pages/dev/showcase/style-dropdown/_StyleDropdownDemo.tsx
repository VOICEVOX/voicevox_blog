import OptionDropdown from "@/components/OptionDropdown";
import { useState } from "react";

type Props = { styles: string[] };

/** スタイル選択を閉じた状態で表示する */
export function StyleDropdownClosed({ styles }: Props) {
  return <StyleDropdownDemo styles={styles} />;
}

/** スタイル選択を開いた状態で表示する */
export function StyleDropdownOpened({ styles }: Props) {
  return <StyleDropdownDemo styles={styles} debugForceOpen={true} />;
}

function StyleDropdownDemo({
  styles,
  debugForceOpen,
}: Props & { debugForceOpen?: boolean }) {
  const [selectedStyle, setSelectedStyle] = useState(styles[0]);

  return (
    <OptionDropdown
      options={styles}
      value={selectedStyle}
      onValueChange={setSelectedStyle}
      ariaLabel="デモのサンプルボイスのスタイルを選択"
      size="md"
      shape="pill"
      kind="outline"
      debugForceOpen={debugForceOpen}
    />
  );
}
