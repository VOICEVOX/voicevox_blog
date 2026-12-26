import { characterKeys } from "@/constants/characterEntry";
import { characterInfos } from "@/constants/characterInfo";

/** ソングかハミングを持つキャラクターをトークと同じ順に並べる */
export const orderedCharacterKeys = characterKeys.filter(
  (key) => characterInfos[key].songVoiceAudios.length > 0,
);

/** ソングの一覧に表示するキャラクター */
export const songCharacterKeys = orderedCharacterKeys.filter((key) =>
  characterInfos[key].songVoiceAudios.some(
    ({ styleType }) => styleType === "song",
  ),
);

/** ハミングの一覧に表示するキャラクター */
export const hummingCharacterKeys = orderedCharacterKeys.filter((key) =>
  characterInfos[key].songVoiceAudios.some(
    ({ styleType }) => styleType === "humming",
  ),
);
