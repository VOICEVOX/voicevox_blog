import PlayButton from "@/components/PlayButton/PlayButton";
import StyleDropdown, {
  useStyleDropdownController,
} from "@/components/StyleDropdown";
import { assertNonNullable } from "@/helper";
import { useMemo } from "react";

export default function AudioSample({
  audioSamples,
  characterName,
}: {
  audioSamples: { style: string; urls: readonly string[] }[];
  characterName: string;
}) {
  const styles = useMemo(
    () => audioSamples.map((value) => value.style),
    [audioSamples],
  );
  const { selectedStyle, setSelectedStyle } = useStyleDropdownController({
    styles,
  });
  const selectedAudioUrls = useMemo(() => {
    const selectedAudioSample = audioSamples.find(
      ({ style }) => style == selectedStyle,
    );
    assertNonNullable(selectedAudioSample);
    return selectedAudioSample.urls;
  }, [audioSamples, selectedStyle]);
  assertNonNullable(selectedStyle);

  return (
    <div className="space-y-sm">
      <hr className="vv-hr" />
      <div className="flex gap-x-2.5">
        <div className="flex flex-1 flex-col items-center gap-y-0.75">
          <span className="whitespace-nowrap">音声サンプル</span>
          <div className="flex gap-0.75">
            {selectedAudioUrls.map((url, index) => (
              <PlayButton
                key={index}
                url={url}
                name={`${characterName}の${selectedStyle}スタイルのサンプルボイス${index + 1}`}
                size="sm"
              />
            ))}
          </div>
        </div>
        {styles.length > 1 && (
          <div className="flex min-w-0 flex-1 flex-col items-center gap-y-0.75">
            <span className="whitespace-nowrap">スタイル</span>
            {/* 幅に収まらないスタイル名を省略する
                TODO: 省略はここだけなので呼び出し側で無理やり指定している。
                Button側で標準動作にするか、コンポーネントのオプションにするか検討する。 */}
            <StyleDropdown
              className="max-w-full [&_.vv-button-label]:block [&_.vv-button-label]:truncate [&_button]:max-w-full"
              styles={styles}
              selectedStyle={selectedStyle}
              setSelectedStyle={setSelectedStyle}
              characterName={characterName}
            />
          </div>
        )}
      </div>
      <hr className="vv-hr" />
    </div>
  );
}
