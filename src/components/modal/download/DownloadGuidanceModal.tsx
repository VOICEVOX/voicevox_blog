/**
 * Zip版・tar.gz版の案内モーダル
 */
import ModalShell from "../ModalShell";
import Button from "@/components/ui/Button/Button";
import { $downloadGuidanceModal, type DownloadFile } from "@/store";
import { faDownload } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useStore } from "@nanostores/react";
import { Fragment, useState } from "react";

export default function DownloadGuidanceModal() {
  const store = useStore($downloadGuidanceModal);
  const [clickedUrls, setClickedUrls] = useState(new Set<string>());
  if (!store.show) return undefined;

  const { packageType, editorFile, engineFiles } = store;
  const isSplit = engineFiles.length > 1;

  const downloadButton = (file: DownloadFile, name: string, label: string) => {
    const clicked = clickedUrls.has(file.url);
    return (
      <Button
        href={file.url}
        target="_blank"
        rel="noreferrer"
        download={file.name}
        onClickCapture={() =>
          setClickedUrls(new Set(clickedUrls).add(file.url))
        }
        aria-label={`${name}をダウンロード`}
        kind={clicked ? "outline" : "solid"}
        tone={clicked ? "neutral" : "primary"}
        shape="pill"
        size="md"
        compact
        icon={<FontAwesomeIcon icon={faDownload} />}
        className="w-full"
      >
        {label}
      </Button>
    );
  };

  return (
    <ModalShell
      isActive={store.show}
      title="VOICEVOX ダウンロード案内"
      onClose={() => $downloadGuidanceModal.set({ show: false })}
    >
      <div className="space-y-md">
        <div className="gap-sm flex flex-col items-center text-center">
          <h3 className="mb-0 text-lg font-semibold text-neutral-700">
            {isSplit ? "３" : "２"}つのファイルをダウンロード
          </h3>
          <div className="gap-y-md max-sm:gap-x-xl flex flex-wrap justify-center gap-x-10">
            <div className="space-y-xs w-40 max-sm:w-33">
              <p className="text-base font-medium text-black">エディター</p>
              {downloadButton(editorFile, "エディター", "ダウンロード")}
            </div>
            <div
              className={`space-y-xs ${isSplit ? "w-76" : "w-40 max-sm:w-33"}`}
            >
              <p className="text-base font-medium text-black">エンジン</p>
              <div className="gap-xs flex items-center">
                {engineFiles.map((file, index) => (
                  <Fragment key={file.url}>
                    {index > 0 && (
                      <span
                        aria-hidden="true"
                        className="text-lg font-bold text-neutral-600"
                      >
                        ＋
                      </span>
                    )}
                    <div className="flex-1">
                      {isSplit
                        ? downloadButton(
                            file,
                            `エンジン Part ${index + 1}`,
                            `Part ${index + 1}`,
                          )
                        : downloadButton(file, "エンジン", "ダウンロード")}
                    </div>
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>

        <hr className="vv-hr" />

        <div className="gap-sm flex flex-col items-center text-center">
          <h3 className="mb-0 text-lg font-semibold text-neutral-700">
            - Step 1 -
          </h3>
          <p className="text-base text-black">
            エディターの {packageType} ファイルを展開して VOICEVOX を起動
          </p>
        </div>

        <hr className="vv-hr" />

        <div className="gap-sm flex flex-col items-center text-center">
          <h3 className="mb-0 text-lg font-semibold text-neutral-700">
            - Step 2 -
          </h3>
          <p className="text-base text-black">
            起動時に「エンジンのセットアップ」が表示されたら
            <br />
            <b>ファイルからインストールする</b>を選択
          </p>
        </div>
      </div>
    </ModalShell>
  );
}
