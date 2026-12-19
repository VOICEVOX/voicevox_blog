import { characterKeys } from "@/constants/characterEntry";
import { characterInfos } from "@/constants/characterInfo";

export const orderedCharacterKeys = characterKeys.filter(
  (key) => characterInfos[key].songVoiceAudios.length > 0,
);

export const songCharacterKeys = orderedCharacterKeys.filter((key) =>
  characterInfos[key].songVoiceAudios.some(
    ({ styleType }) => styleType === "song",
  ),
);

export const hummingCharacterKeys = orderedCharacterKeys.filter((key) =>
  characterInfos[key].songVoiceAudios.some(
    ({ styleType }) => styleType === "humming",
  ),
);
