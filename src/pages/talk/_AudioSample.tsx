import OptionDropdown from "@/components/OptionDropdown";
import PlayButton from "@/components/PlayButton/PlayButton";
import { assertNonNullable } from "@/helper";
import { useState } from "react";

export default function AudioSample({
  audioSamples,
  characterName,
}: {
  audioSamples: { style: string; urls: readonly string[] }[];
  characterName: string;
}) {
  const [selectedStyle, setSelectedStyle] = useState(audioSamples[0].style);
  const selectedAudioSample = audioSamples.find(
    ({ style }) => style === selectedStyle,
  );
  assertNonNullable(selectedAudioSample);

  return (
    <div className="space-y-sm">
      <hr className="vv-hr" />
      <div className="flex gap-x-2.5">
        <div className="flex flex-1 flex-col items-center gap-y-0.75">
          <span className="whitespace-nowrap">音声サンプル</span>
          <div className="flex gap-0.75">
            {selectedAudioSample.urls.map((url, index) => (
              <PlayButton
                key={index}
                url={url}
                name={`${characterName}の${selectedStyle}スタイルのサンプルボイス${index + 1}`}
                size="sm"
              />
            ))}
          </div>
        </div>
        {audioSamples.length > 1 && (
          <div className="flex min-w-0 flex-1 flex-col items-center gap-y-0.75">
            <span className="whitespace-nowrap">スタイル</span>
            {/* 幅に収まらないスタイル名を省略する
                TODO: 省略はここだけなので呼び出し側で無理やり指定している。
                Button側で標準動作にするか、コンポーネントのオプションにするか検討する。 */}
            <OptionDropdown
              options={audioSamples.map(({ style }) => style)}
              value={selectedStyle}
              onValueChange={setSelectedStyle}
              ariaLabel={`${characterName}のサンプルボイスのスタイルを選択`}
              size="md"
              shape="pill"
              kind="outline"
              className="max-w-full [&_.vv-button-label]:block [&_.vv-button-label]:truncate [&_button]:max-w-full"
            />
          </div>
        )}
      </div>
      <hr className="vv-hr" />
    </div>
  );
}
