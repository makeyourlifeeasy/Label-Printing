import React, { useState } from 'react';
import { Check, Download, Monitor, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await promptInstall();
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install ThermalBatch as a standalone offline desktop app"
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 border border-blue-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                  <Monitor className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Install ThermalBatch Desktop App
                  </h3>
                  <p className="text-xs text-slate-500">
                    Opens in its own window and works 100% offline
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3.5">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-blue-700">1.</span>
                  <span>
                    Tap the <Share className="w-3.5 h-3.5 inline mx-0.5 text-blue-700" />{' '}
                    <strong>Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-blue-700">2.</span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-blue-700">3.</span>
                  <span>
                    Tap <strong>Add</strong> to launch ThermalBatch anytime offline.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3.5">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-blue-700">1.</span>
                  <span>
                    Open your live app link in <strong>Google Chrome</strong> or{' '}
                    <strong>Microsoft Edge</strong> (outside any embedded preview).
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-blue-700">2.</span>
                  <span>
                    Click the <strong>Install App</strong> button here or the{' '}
                    <strong>Install icon</strong> in the right side of the browser address bar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-blue-700">3.</span>
                  <span>
                    ThermalBatch will be added to your Desktop &amp; Start Menu and will keep all
                    23 sticker templates &amp; fonts cached for offline printing.
                  </span>
                </li>
              </ol>
            )}

            <div className="flex items-center justify-between pt-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <Check className="w-3.5 h-3.5" />
                Offline service worker ready
              </span>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
