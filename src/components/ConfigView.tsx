import { RotateCcw } from 'lucide-react';
import type { LoaderConfig } from '../types';

interface ConfigViewProps {
  config: LoaderConfig;
  onChange: (next: LoaderConfig) => void;
  onReset: () => void;
}

export function ConfigView({ config, onChange, onReset }: ConfigViewProps) {
  const update = <K extends keyof LoaderConfig>(key: K, value: LoaderConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Configuration SD Aroma &amp; USB FAT32
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Chaque modification régénère automatiquement <span className="font-mono text-xs">config.ini</span> et <span className="font-mono text-xs">src/config/loader_config.hpp</span> dans le projet C++ exporté.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Réinitialiser
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Carte SD (Aroma) &amp; périphérique USB FAT32
          </h2>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <p className="font-medium text-slate-800">
              Carte SD de lancement ({config.environment})
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
              {config.sdMountPoint} · sd:/wiiu/apps/fatloader_u/fatloader_u.{config.environment === 'Aroma' ? 'wuhb' : 'rpx'} (FAT32 MBR)
            </p>
          </div>

          <div>
            <label htmlFor="cfg-mount" className="mb-1.5 block text-sm font-medium text-slate-800">
              Second périphérique USB externe (FAT32)
            </label>
            <select
              id="cfg-mount"
              value={config.usbMountPoint}
              onChange={(e) => update('usbMountPoint', e.target.value as LoaderConfig['usbMountPoint'])}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
            >
              <option value="usb_fat32:/">usb_fat32:/ (libmocha + fatfs)</option>
              <option value="usb01:/">usb01:/ (libfat / port USB)</option>
              <option value="storage_usb01:/">storage_usb01:/ (plugin USB-FAT32)</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-patch" className="mb-1.5 block text-sm font-medium text-slate-800">
              Mode d’accès USB FAT32 sous Wii U
            </label>
            <select
              id="cfg-patch"
              value={config.fat32PatchMode}
              onChange={(e) => update('fat32PatchMode', e.target.value as LoaderConfig['fat32PatchMode'])}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
            >
              <option value="libmocha + fatfs (USB FAT32)">libmocha + fatfs (recommandé Aroma)</option>
              <option value="ISFShax + USB-FAT32">ISFShax + USB-FAT32</option>
              <option value="Mocha + Loadiine Redirect">Mocha + Loadiine Redirect</option>
              <option value="vWii Only (cIOS d2x v11)">Mode vWii uniquement (jeux Wii)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-env" className="mb-1.5 block text-sm font-medium text-slate-800">
                Environnement
              </label>
              <select
                id="cfg-env"
                value={config.environment}
                onChange={(e) => update('environment', e.target.value as LoaderConfig['environment'])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value="Aroma">Aroma (.wuhb)</option>
                <option value="Tiramisu">Tiramisu (.rpx)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-cluster" className="mb-1.5 block text-sm font-medium text-slate-800">
                Clusters FAT32
              </label>
              <select
                id="cfg-cluster"
                value={config.clusterSizeKb}
                onChange={(e) => update('clusterSizeKb', Number(e.target.value) as 32 | 64)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value={32}>32 Kio</option>
                <option value={64}>64 Kio</option>
              </select>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Découpage auto (&gt; 4 Gio) &amp; transition vWii
          </h2>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-split" className="mb-1.5 block text-sm font-medium text-slate-800">
                Taille max segment
              </label>
              <select
                id="cfg-split"
                value={config.splitSizeMode}
                onChange={(e) => update('splitSizeMode', e.target.value as LoaderConfig['splitSizeMode'])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value="4gib-aligned">4 Gio aligné 32 Kio</option>
                <option value="2gib-safe">2 Gio (sécurisé)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-buffer" className="mb-1.5 block text-sm font-medium text-slate-800">
                Tampon MEM2 (Wii U)
              </label>
              <select
                id="cfg-buffer"
                value={config.splitBufferMb}
                onChange={(e) => update('splitBufferMb', Number(e.target.value) as 2 | 4 | 8)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value={2}>2 Mio</option>
                <option value={4}>4 Mio (recommandé)</option>
                <option value={8}>8 Mio</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-vwii-loader" className="mb-1.5 block text-sm font-medium text-slate-800">
                Lanceur vWii
              </label>
              <select
                id="cfg-vwii-loader"
                value={config.vwiiLoaderName}
                onChange={(e) => {
                  const loader = e.target.value as LoaderConfig['vwiiLoaderName'];
                  const defaultId =
                    loader === 'USB Loader GX'
                      ? 'UNEO'
                      : loader === 'WiiFlow Lite'
                      ? 'WFLR'
                      : 'UCXF';
                  onChange({ ...config, vwiiLoaderName: loader, vwiiForwarderId: defaultId });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value="USB Loader GX">USB Loader GX</option>
                <option value="WiiFlow Lite">WiiFlow Lite</option>
                <option value="Configurable USB Loader">Configurable USB Loader</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-fwd" className="mb-1.5 block text-sm font-medium text-slate-800">
                ID forwarder (4 car.)
              </label>
              <input
                id="cfg-fwd"
                type="text"
                maxLength={4}
                value={config.vwiiForwarderId}
                onChange={(e) =>
                  update('vwiiForwarderId', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              />
              {config.vwiiForwarderId.length !== 4 && (
                <p className="mt-1 text-xs text-amber-700">
                  4 caractères alphanumériques requis (ex. UNEO).
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-4">
            {(
              [
                { key: 'autoSplitOnOver4Gb', label: 'Découper automatiquement tout fichier supérieur à 4 Gio' },
                { key: 'gamepadMirror', label: 'Afficher le miroir sur l’écran du GamePad' },
                { key: 'autoBootLast', label: 'Démarrer automatiquement le dernier jeu lancé' },
                { key: 'enableDebugLog', label: 'Activer le journal de diagnostic sur carte SD' },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex cursor-pointer items-center gap-3 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={config[item.key]}
                  onChange={(e) => update(item.key, e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#007BA1] focus:ring-[#009AC7]"
                />
                {item.label}
              </label>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
