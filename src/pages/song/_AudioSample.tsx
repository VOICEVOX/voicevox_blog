import OptionDropdown from "@/components/OptionDropdown";
import PlayButton from "@/components/PlayButton/PlayButton";
import IconButton from "@/components/ui/IconButton/IconButton";
import type { CharacterInfo } from "@/constants/type";
import { assertNonNullable } from "@/helper";
import {
  faBackwardStep,
  faForwardStep,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";

const SAMPLE_NAMES = ["サンプル01", "サンプル02", "サンプル03"];

type Props = {
  audioSamples: CharacterInfo["songVoiceAudios"];
  characterName: string;
  color: string;
};

function useAudioSample(audioSamples: Props["audioSamples"]) {
  const [{ selectedStyle, sampleIndex }, setSelection] = useState({
    selectedStyle: audioSamples[0].style,
    sampleIndex: 0,
  });
  const selectedAudioSample = audioSamples.find(
    ({ style }) => style === selectedStyle,
  );
  assertNonNullable(selectedAudioSample);

  const selectStyle = (style: string) => {
    if (style === selectedStyle) return;
    setSelection({ selectedStyle: style, sampleIndex: 0 });
  };

  const selectSample = (sampleIndex: number) => {
    setSelection({ selectedStyle, sampleIndex });
  };

  return {
    selectedStyle,
    selectStyle,
    sampleIndex,
    selectSample,
    urls: selectedAudioSample.urls,
  };
}

/** ソングのサンプル音声を選んで再生する */
export function SongAudioSample({ audioSamples, characterName, color }: Props) {
  const { selectedStyle, selectStyle, sampleIndex, selectSample, urls } =
    useAudioSample(audioSamples);
  const hasMultipleStyles = audioSamples.length > 1;
  const sampleName = SAMPLE_NAMES[sampleIndex];
  const triggerClassName = "vv-button-compact border-none bg-transparent";

  return (
    <>
      {hasMultipleStyles && (
        <OptionDropdown
          options={audioSamples.map(({ style }) => style)}
          value={selectedStyle}
          onValueChange={selectStyle}
          ariaLabel={`${characterName}のソングのスタイルを選択。現在は${selectedStyle}`}
          size="md"
          shape="rounded"
          triggerClassName={triggerClassName}
        />
      )}
      {urls.length > 0 && (
        <div
          className={`gap-xs flex items-center ${hasMultipleStyles ? "pt-2xs" : "pt-sm"}`}
        >
          <PlayButton
            key={urls[sampleIndex]}
            url={urls[sampleIndex]}
            name={`${characterName}のソング ${selectedStyle}の${sampleName}`}
            color={color}
          />
          <OptionDropdown
            options={SAMPLE_NAMES}
            value={sampleName}
            onValueChange={(name) => selectSample(SAMPLE_NAMES.indexOf(name))}
            ariaLabel={`${characterName}のソングのサンプルを選択。現在は${sampleName}`}
            size="md"
            shape="rounded"
            triggerClassName={triggerClassName}
          />
        </div>
      )}
    </>
  );
}

/** ハミングのサンプル音声を選んで再生する */
export function HummingAudioSample({
  audioSamples,
  characterName,
  color,
}: Props) {
  const { selectedStyle, selectStyle, sampleIndex, selectSample, urls } =
    useAudioSample(audioSamples);

  const moveSample = (offset: -1 | 1) => {
    selectSample((sampleIndex + offset + urls.length) % urls.length);
  };

  return (
    <>
      {audioSamples.length > 1 ? (
        <OptionDropdown
          options={audioSamples.map(({ style }) => style)}
          value={selectedStyle}
          onValueChange={selectStyle}
          ariaLabel={`${characterName}のハミングのスタイルを選択。現在は${selectedStyle}`}
          size="sm"
          shape="pill"
          triggerClassName="border-none bg-transparent"
        />
      ) : (
        /* NOTE: スタイルを選択できるカードと文字の大きさ・太さ・位置を揃えるため */
        <p className="vv-button-size-sm flex h-(--vv-button-height) items-center text-(length:--vv-button-font-size) font-(--vv-button-font-weight)">
          {selectedStyle}
        </p>
      )}
      {urls.length > 0 && (
        <div className="gap-xs pt-2xs mt-auto flex items-center">
          <IconButton
            size="sm"
            border
            className="text-xs"
            style={{ color }}
            aria-label="前のサンプル音声へ"
            onClick={() => moveSample(-1)}
          >
            <FontAwesomeIcon icon={faBackwardStep} />
          </IconButton>
          <PlayButton
            key={urls[sampleIndex]}
            url={urls[sampleIndex]}
            name={`${characterName}のハミング ${selectedStyle}の${SAMPLE_NAMES[sampleIndex]}`}
            color={color}
          />
          <IconButton
            size="sm"
            border
            className="text-xs"
            style={{ color }}
            aria-label="次のサンプル音声へ"
            onClick={() => moveSample(1)}
          >
            <FontAwesomeIcon icon={faForwardStep} />
          </IconButton>
        </div>
      )}
    </>
  );
}
