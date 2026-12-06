import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  PersonStanding,
  Scale,
  Bug,
  Play,
  SkipForward,
  CheckCircle2,
  X,
  RotateCcw,
} from "lucide-react";
import { motion } from "motion/react";
import { SCANS, stationCall } from "../../../services/stationApi";
import { useCheckupStore, type VitalsData } from "../../stores/useCheckupStore";
import { useStation, type ScanEvent, type ScanKind } from "../hooks/useStation";

interface DebugEntry {
  time: string;
  event: string;
  payload: unknown;
}

const fmt = (v: number | null | undefined, dp = 1) =>
  v == null || Number.isNaN(Number(v)) ? "--" : Number(v).toFixed(dp);

export function InstructionScreen() {
  const navigate = useNavigate();
  const station = useStation();

  const vitals = useCheckupStore((s) => s.vitals);
  const stepStatus = useCheckupStore((s) => s.stepStatus);
  const updateVitals = useCheckupStore((s) => s.updateVitals);
  const setStepStatus = useCheckupStore((s) => s.setStepStatus);

  const [activePhase, setActivePhase] = useState<"height" | "weight">("height");
  const [runningMode, setRunningMode] = useState<"both" | ScanKind | null>(
    null,
  );
  const [heightPct, setHeightPct] = useState(0);
  const [weightPct, setWeightPct] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [isError, setIsError] = useState(false);

  // Debug modal state
  const [debugOpen, setDebugOpen] = useState(false);
  const [lastRawResponse, setLastRawResponse] = useState<unknown>(null);
  const [debugLogs, setDebugLogs] = useState<DebugEntry[]>([]);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const appendLog = (event: string, payload: unknown) => {
    const time = new Date().toLocaleTimeString();
    setDebugLogs((prev) => [{ time, event, payload }, ...prev.slice(0, 29)]);
  };

  // Stream live station scan events while running
  useEffect(() => {
    if (!station.scan || runningMode == null) return;
    const scanType = station.scan.scan;
    if (scanType === "height" || scanType === "weight") {
      const pct = Math.max(
        0,
        Math.min(100, Math.round((station.scan.progress || 0) * 100)),
      );
      if (scanType === "height") setHeightPct(pct);
      if (scanType === "weight") setWeightPct(pct);
      if (station.scan.message) setStatusMsg(station.scan.message);
      appendLog(`station.scan (${scanType})`, station.scan);
    }
  }, [station.scan, runningMode]);

  const heightDone = Boolean(stepStatus.height);
  const weightDone = Boolean(stepStatus.weight);
  const allComplete = heightDone && weightDone;
  const isBusy = runningMode != null;

  const clearFields = (kind: ScanKind) => {
    const fields = Object.values(SCANS[kind].fields) as (keyof VitalsData)[];
    const empty: Partial<VitalsData> = {};
    for (const f of fields) empty[f] = undefined;
    updateVitals(empty);
  };

  const executeSingleScan = async (kind: ScanKind): Promise<boolean> => {
    const spec = SCANS[kind];
    setActivePhase(kind);
    if (kind === "height") setHeightPct(0);
    if (kind === "weight") setWeightPct(0);

    setStepStatus(kind, null);
    clearFields(kind);
    appendLog(`POST ${spec.url} (start)`, { kind });

    try {
      const res = await stationCall("POST", spec.url);
      setLastRawResponse(res);
      appendLog(`POST ${spec.url} (response)`, res);

      if (!alive.current) return false;

      const ok = Boolean(res.ok && res.json?.ok && res.json?.result);
      if (ok) {
        const mapped: Partial<VitalsData> = {};
        for (const [fromKey, toKey] of Object.entries(spec.fields)) {
          mapped[toKey as keyof VitalsData] =
            res.json.result[fromKey] ?? undefined;
        }
        updateVitals(mapped);
        setStepStatus(kind, "done");
        if (kind === "height") setHeightPct(100);
        if (kind === "weight") setWeightPct(100);
        return true;
      }

      setIsError(true);
      setStatusMsg(
        res.json?.message ||
          res.json?.error ||
          (kind === "height" ? "Height scan failed" : "Weight scan failed"),
      );
      return false;
    } catch (err) {
      if (!alive.current) return false;
      setIsError(true);
      setStatusMsg(`Connection error reading ${kind} sensor`);
      appendLog(`POST ${spec.url} (error)`, String(err));
      return false;
    }
  };

  // Start both height and weight together while user stands on the scale under the height sensor
  const handleStartBoth = async () => {
    if (isBusy) return;
    setRunningMode("both");
    setIsError(false);
    setHeightPct(0);
    setWeightPct(0);
    setStatusMsg(
      "កំពុងវាស់កម្ពស់ និងទម្ងន់... សូមឈរឱ្យត្រង់ និងនឹងលើជញ្ជីង (Measuring height & weight...)",
    );

    try {
      // The ESP32 runs one scan at a time ("A scan is already running" -> 409),
      // so run height first, then weight, instead of in parallel.
      const hOk = await executeSingleScan("height");
      if (!alive.current) return;
      const wOk = await executeSingleScan("weight");

      if (!alive.current) return;

      if (hOk && wOk) {
        setIsError(false);
        setStatusMsg(
          "វាស់កម្ពស់ និងទម្ងន់បានជោគជ័យ — សូមចុចបន្ត (Height & Weight complete)",
        );
        setTimeout(() => {
          const latest = useCheckupStore.getState().stepStatus;
          if (latest.height && latest.weight && alive.current) {
            navigate("/instructions/2");
          }
        }, 1200);
      } else if (hOk || wOk) {
        setStatusMsg(
          hOk
            ? "កម្ពស់រួចរាល់ — សូមពិនិត្យ ឬវាស់ទម្ងន់ម្តងទៀត (Check Weight)"
            : "ទម្ងន់រួចរាល់ — សូមពិនិត្យ ឬវាស់កម្ពស់ម្តងទៀត (Check Height)",
        );
      }
    } finally {
      if (alive.current) setRunningMode(null);
    }
  };

  // Single scan fallback / retry for either height or weight
  const handleRunSingle = async (kind: ScanKind) => {
    if (isBusy) return;
    setRunningMode(kind);
    setIsError(false);
    setStatusMsg(
      kind === "height"
        ? "កំពុងវាស់កម្ពស់... សូមឈរឱ្យត្រង់ (Measuring height...)"
        : "កំពុងថ្លឹងទម្ងន់... សូមឈរឱ្យនឹង (Measuring weight...)",
    );

    try {
      const ok = await executeSingleScan(kind);
      if (!alive.current || !ok) return;

      setIsError(false);
      setStatusMsg(
        kind === "height"
          ? "វាស់កម្ពស់បានជោគជ័យ (Height complete)"
          : "ថ្លឹងទម្ងន់បានជោគជ័យ (Weight complete)",
      );

      const latest = useCheckupStore.getState().stepStatus;
      if (latest.height && latest.weight) {
        setTimeout(() => {
          const cur = useCheckupStore.getState().stepStatus;
          if (cur.height && cur.weight && alive.current) {
            navigate("/instructions/2");
          }
        }, 1200);
      }
    } finally {
      if (alive.current) setRunningMode(null);
    }
  };

  const skipScan = (kind: ScanKind) => {
    if (isBusy) return;
    clearFields(kind);
    setIsError(false);
    if (kind === "height") setHeightPct(100);
    if (kind === "weight") setWeightPct(100);
    setStepStatus(kind, "skipped");
    setStatusMsg(
      kind === "height"
        ? "បានរំលងការវាស់កម្ពស់ (Height skipped)"
        : "បានរំលងការថ្លឹងទម្ងន់ (Weight skipped)",
    );
    appendLog("skipScan", { kind });

    if (kind === "height" && !useCheckupStore.getState().stepStatus.weight) {
      setActivePhase("weight");
    }
  };

  const liveEvent: ScanEvent | null = station.scan ?? null;

  const displayHeight =
    (runningMode === "both" || runningMode === "height") &&
    liveEvent?.scan === "height" &&
    liveEvent.live != null
      ? liveEvent.live
      : vitals.height_cm;

  const displayWeight =
    (runningMode === "both" || runningMode === "weight") &&
    liveEvent?.scan === "weight" &&
    liveEvent.live != null
      ? liveEvent.live
      : vitals.weight_kg;

  const overallProgress = allComplete
    ? 100
    : Math.round(
        ((heightDone ? 100 : heightPct) + (weightDone ? 100 : weightPct)) / 2,
      );

  const footerText = allComplete
    ? "កម្ពស់ និងទម្ងន់រួចរាល់ — សូមចុចបន្ត (Complete — please click Next)"
    : statusMsg ||
      "ឈរលើជញ្ជីងក្រោមសេនស័រកម្ពស់ ហើយចុច 'ចាប់ផ្តើមវាស់ទាំងពីរ (Start Both)'";

  return (
    <div className="flex flex-col h-full bg-slate-50 relative font-['Noto_Sans_Khmer',sans-serif]">
      {/* Top Navigation */}
      <div className="absolute top-6 left-6 z-10 flex justify-between items-center w-[calc(100%-3rem)] gap-3">
        <button
          type="button"
          onClick={() => navigate("/handwash")}
          disabled={isBusy}
          className="flex items-center space-x-2 text-teal-800 bg-white/90 backdrop-blur px-4 py-2 rounded-lg shadow-sm font-bold active:scale-95 transition-transform disabled:opacity-50"
        >
          <ArrowLeft size={22} />
          <span>ត្រឡប់ក្រោយ</span>
        </button>

        {/* Step Indicator */}
        <div className="flex items-center space-x-2 bg-white/90 backdrop-blur px-4 py-2 rounded-lg shadow-sm">
          <span className="w-8 h-8 bg-teal-600 text-white rounded-full flex items-center justify-center font-bold text-sm">
            ១
          </span>
          <div className="w-8 h-1 bg-slate-200 rounded" />
          <span className="w-8 h-8 bg-slate-200 text-slate-400 rounded-full flex items-center justify-center font-bold text-sm">
            ២
          </span>
          <div className="w-8 h-1 bg-slate-200 rounded" />
          <span className="w-8 h-8 bg-slate-200 text-slate-400 rounded-full flex items-center justify-center font-bold text-sm">
            ៣
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* <button
            type="button"
            onClick={() => setDebugOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold shadow-sm active:scale-95 transition-all"
            title="Verify height & weight telemetry"
          >
            <Bug size={16} />
            <span>Debug Data</span>
          </button> */}

          <button
            type="button"
            onClick={() => navigate("/instructions/2")}
            disabled={!allComplete || isBusy}
            className={`flex items-center space-x-2 px-6 py-2 rounded-lg shadow-sm font-bold transition-all min-w-[175px] justify-center ${
              allComplete && !isBusy
                ? "text-white bg-teal-600 hover:bg-teal-700 active:scale-95 animate-pulse"
                : "text-slate-400 bg-slate-300 cursor-not-allowed opacity-80"
            }`}
          >
            <span>បន្តទៅមុខ (Next)</span>
            <ArrowRight size={22} />
          </button>
        </div>
      </div>

      {/* Header */}
      <div className="pt-24 pb-4 px-8 text-center bg-white shadow-sm z-0">
        <h1 className="font-['Moul'] text-3xl text-teal-900 mb-1.5">
          ការណែនាំអំពីរបៀបវាស់វែងសុខភាព
        </h1>
        <p className="text-lg text-slate-500">
          Instructions for Health Measurements — Step 1 of 3 (Height &amp;
          Weight Together)
        </p>
      </div>

      {/* Single Center Card */}
      <div className="flex-1 p-6 flex items-center justify-center overflow-y-auto">
        <motion.div
          className="bg-white rounded-3xl shadow-xl border-2 border-teal-100 p-7 sm:p-9 flex flex-col items-center text-center max-w-lg w-full relative overflow-hidden"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.35 }}
        >
          {/* Outer pulse rings */}
          <motion.div
            className="absolute w-56 h-56 rounded-full border-4 border-teal-200 pointer-events-none"
            animate={
              isBusy
                ? { scale: [1, 1.15, 1], opacity: [0.7, 0.25, 0.7] }
                : { scale: [1, 1.08, 1], opacity: [0.45, 0.15, 0.45] }
            }
            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute w-44 h-44 rounded-full border-4 border-teal-300 pointer-events-none"
            animate={
              isBusy
                ? { scale: [1.15, 1, 1.15], opacity: [0.25, 0.7, 0.25] }
                : { scale: [1.08, 1, 1.08], opacity: [0.15, 0.45, 0.15] }
            }
            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Visual Preview Toggle (Height Sensor vs Weight Scale) */}
          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-2xl mb-4 relative z-10">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setActivePhase("height")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                activePhase === "height"
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              {heightDone && <CheckCircle2 size={14} />}
              <span>១. កម្ពស់ (Height)</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setActivePhase("weight")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                activePhase === "weight"
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              {weightDone && <CheckCircle2 size={14} />}
              <span>២. ទម្ងន់ (Weight)</span>
            </button>
          </div>

          {/* Center Icon + Ultrasonic / Scale Animation */}
          <div className="w-28 h-28 bg-teal-50 rounded-full flex items-center justify-center mb-4 shadow-inner relative z-10">
            {activePhase === "height" ? (
              <>
                <PersonStanding size={60} className="text-teal-600" />
                <motion.div
                  className="absolute -top-2 w-14 h-3 bg-teal-400 rounded-full opacity-60"
                  animate={{ y: [0, 12, 0], opacity: [0.6, 0.2, 0.6] }}
                  transition={{ duration: 1.8, repeat: Infinity }}
                />
                <div className="absolute -bottom-3 w-24 h-4 bg-slate-300 rounded-md opacity-60" />
              </>
            ) : (
              <>
                <Scale size={56} className="text-teal-600" />
                <div className="absolute -bottom-3 w-24 h-4 bg-teal-200 rounded-md opacity-80" />
              </>
            )}
          </div>

          <h3 className="font-['Moul'] text-2xl text-teal-900 mb-1 z-10 leading-relaxed">
            ១. ឈរត្រង់លើជញ្ជីង
          </h3>
          <p className="text-sm sm:text-base text-teal-700 font-bold mb-2 z-10">
            វាស់កម្ពស់ និងទម្ងន់ព្រមគ្នា (Stand straight on scale under height
            sensor)
          </p>

          {/* Live / Recorded Both Readouts */}
          <div className="grid grid-cols-2 gap-3 w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 mb-3 z-10">
            <div>
              <span className="text-[11px] font-bold uppercase text-slate-400 block">
                Height ({stepStatus.height ?? "pending"})
              </span>
              <span className="text-2xl font-black text-teal-950 tabular-nums">
                {fmt(displayHeight, 1)}
                <span className="text-xs font-semibold text-slate-400 ml-1">
                  cm
                </span>
              </span>
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase text-slate-400 block">
                Weight ({stepStatus.weight ?? "pending"})
              </span>
              <span className="text-2xl font-black text-teal-950 tabular-nums">
                {fmt(displayWeight, 1)}
                <span className="text-xs font-semibold text-slate-400 ml-1">
                  kg
                </span>
              </span>
            </div>
          </div>

          {/* Primary Combined Start Button */}
          <button
            type="button"
            onClick={handleStartBoth}
            disabled={isBusy}
            className="w-full py-3.5 px-5 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white font-bold rounded-2xl shadow-lg shadow-teal-700/20 flex items-center justify-center gap-2 transition-all disabled:opacity-40 z-10"
          >
            <Play size={18} className="fill-white" />
            <span>
              {runningMode === "both"
                ? `កំពុងវាស់ទាំងពីរ... (${overallProgress}%)`
                : "ចាប់ផ្តើមវាស់ទាំងពីរ (Start Height & Weight)"}
            </span>
          </button>

          {/* Individual Retry / Skip Row */}
          <div className="grid grid-cols-2 gap-2 w-full mt-2.5 z-10">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleRunSingle("height")}
                disabled={isBusy}
                className="flex-1 py-2 px-2.5 rounded-xl bg-white hover:bg-teal-50 border border-teal-200 text-teal-800 text-xs font-bold active:scale-95 transition-all disabled:opacity-40"
              >
                {runningMode === "height"
                  ? `កម្ពស់ ${heightPct}%`
                  : "វាស់កម្ពស់"}
              </button>
              <button
                type="button"
                onClick={() => skipScan("height")}
                disabled={isBusy}
                className="py-2 px-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-xs font-bold flex items-center gap-1 active:scale-95 transition-all disabled:opacity-40"
                title="Skip height"
              >
                <SkipForward size={14} />
                <span>រំលង</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleRunSingle("weight")}
                disabled={isBusy}
                className="flex-1 py-2 px-2.5 rounded-xl bg-white hover:bg-teal-50 border border-teal-200 text-teal-800 text-xs font-bold active:scale-95 transition-all disabled:opacity-40"
              >
                {runningMode === "weight"
                  ? `ទម្ងន់ ${weightPct}%`
                  : "ថ្លឹងទម្ងន់"}
              </button>
              <button
                type="button"
                onClick={() => skipScan("weight")}
                disabled={isBusy}
                className="py-2 px-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-xs font-bold flex items-center gap-1 active:scale-95 transition-all disabled:opacity-40"
                title="Skip weight"
              >
                <SkipForward size={14} />
                <span>រំលង</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Footer Sensor Progress Bar */}
      <div
        className={`py-4 px-8 flex items-center justify-center space-x-4 shadow-[0_-4px_10px_rgba(0,0,0,0.1)] transition-colors duration-500 z-10 ${
          allComplete
            ? "bg-teal-700 text-white"
            : isError
              ? "bg-rose-800 text-white"
              : "bg-slate-800 text-teal-100"
        }`}
      >
        <div className="relative flex items-center justify-center w-8 h-8 shrink-0">
          <svg className="w-8 h-8 transform -rotate-90">
            <circle
              cx="16"
              cy="16"
              r="14"
              stroke="currentColor"
              strokeWidth="3"
              fill="transparent"
              className="opacity-20"
            />
            <circle
              cx="16"
              cy="16"
              r="14"
              stroke="currentColor"
              strokeWidth="3"
              fill="transparent"
              strokeDasharray={2 * Math.PI * 14}
              strokeDashoffset={2 * Math.PI * 14 * (1 - overallProgress / 100)}
              className="transition-all duration-150"
            />
          </svg>
          {allComplete && (
            <span className="absolute inset-0 flex items-center justify-center font-bold text-[10px]">
              ✓
            </span>
          )}
        </div>
        <span className="text-base sm:text-lg font-bold">{footerText}</span>
      </div>

      {/* Debug Verification Modal */}
      {debugOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 font-mono text-xs">
          <div className="bg-slate-900 text-slate-100 border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-800 border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-300 font-bold">
                <Bug size={16} />
                <span>Height &amp; Weight Verification Modal</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDebugLogs([]);
                    setLastRawResponse(null);
                  }}
                  className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 flex items-center gap-1"
                >
                  <RotateCcw size={13} />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDebugOpen(false)}
                  className="p-1 rounded bg-slate-700 hover:bg-rose-600 text-white"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <p className="text-teal-400 font-bold mb-1.5">
                    1. Station &amp; Vitals Store
                  </p>
                  <pre className="text-[11px] text-slate-300 overflow-x-auto">
                    {JSON.stringify(
                      {
                        reachable: station.reachable,
                        deviceOnline: station.st?.device?.online ?? null,
                        runningMode,
                        heightPct,
                        weightPct,
                        stepStatus,
                        vitals: {
                          height_cm: vitals.height_cm,
                          weight_kg: vitals.weight_kg,
                        },
                      },
                      null,
                      2,
                    )}
                  </pre>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <p className="text-amber-300 font-bold mb-1.5">
                    2. Last API Response
                  </p>
                  <pre className="text-[11px] text-emerald-300 overflow-x-auto max-h-44">
                    {JSON.stringify(lastRawResponse ?? null, null, 2)}
                  </pre>
                </div>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-sky-400 font-bold mb-2">
                  3. Live Telemetry &amp; Call Log ({debugLogs.length})
                </p>
                {debugLogs.length === 0 ? (
                  <p className="text-slate-500">
                    No sensor events logged yet. Click Start Height &amp; Weight
                    to verify both sensors.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {debugLogs.map((entry, idx) => (
                      <div
                        key={`${entry.time}-${idx}`}
                        className="border-b border-slate-800/80 pb-2 last:border-b-0"
                      >
                        <div className="text-[11px] text-slate-400">
                          [{entry.time}]{" "}
                          <span className="text-amber-300 font-bold">
                            {entry.event}
                          </span>
                        </div>
                        <pre className="text-[11px] text-slate-300 overflow-x-auto mt-0.5">
                          {JSON.stringify(entry.payload, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
