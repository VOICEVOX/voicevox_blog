import OptionDropdown from "@/components/OptionDropdown";
import PlayButton from "@/components/PlayButton/PlayButton";
import type { CharacterInfo } from "@/constants/type";
import { useState } from "react";

export default function AudioSample({
  characterInfo,
}: {
  characterInfo: CharacterInfo;
}) {
  const audioSamples = characterInfo.talkVoiceAudios;
  const [selectedStyle, setSelectedStyle] = useState(audioSamples[0]?.style);

  // FIXME: ブラウザバックで変なステートになるのでフォールバックしている
  const selectedAudioSample =
    audioSamples.find(({ style }) => style === selectedStyle) ??
    audioSamples[0];

  return (
    selectedAudioSample != undefined && (
      <div className="p-md flex w-50 flex-col items-center rounded-2xl bg-white/80">
        <h3 className="text-base font-semibold">サンプルボイス</h3>
        <div className="mt-xs flex flex-row">
          {selectedAudioSample.urls.map((url, index) => (
            <PlayButton
              key={index}
              url={url}
              name={`${characterInfo.name}のサンプルボイス${index + 1}`}
              color={characterInfo.color}
              className="mx-2xs"
            />
          ))}
        </div>
        {audioSamples.length > 1 && (
          <OptionDropdown
            options={audioSamples.map(({ style }) => style)}
            value={selectedAudioSample.style}
            onValueChange={setSelectedStyle}
            ariaLabel={`${characterInfo.name}のサンプルボイスのスタイルを選択`}
            size="md"
            shape="pill"
            kind="outline"
            className="mt-xs"
            direction="up"
          />
        )}
      </div>
    )
  );
}
