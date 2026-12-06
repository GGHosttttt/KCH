import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  Play,
  Square,
  SkipForward,
  Bug,
  X,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { motion } from "motion/react";
import { SCANS, stationCall } from "../../../services/stationApi";
import { useCheckupStore } from "../../stores/useCheckupStore";
import { useStation } from "../hooks/useStation";

const GLUCOSE_DURATION_SEC = 30;

interface DebugEntry {
  time: string;
  event: string;
  payload: unknown;
}

export function InstructionScreen3() {
  const navigate = useNavigate();
  const station = useStation();

  const vitals = useCheckupStore((s) => s.vitals);
  const vitalsStatus = useCheckupStore((s) => s.stepStatus.vitals);
  const updateVitals = useCheckupStore((s) => s.updateVitals);
  const setStepStatus = useCheckupStore((s) => s.setStepStatus);

  const existingGlucose =
    (vitals as Record<string, number | undefined>).glucose_mgdl ??
    vitals.rpg_mgdl ??
    vitals.fpg_mgdl;

  const [hasStarted, setHasStarted] = useState(
    Boolean(
      vitals.spo2_percent != null ||
      existingGlucose != null ||
      vitalsStatus === "done" ||
      vitalsStatus === "skipped",
    ),
  );
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [inputError, setInputError] = useState("");
  const [isError, setIsError] = useState(false);

  const [values, setValues] = useState({
    spo2_percent:
      vitals.spo2_percent != null ? String(vitals.spo2_percent) : "",
    glucose_mgdl: existingGlucose != null ? String(existingGlucose) : "",
    rpg_mgdl: vitals.rpg_mgdl != null ? String(vitals.rpg_mgdl) : "",
    fpg_mgdl: vitals.fpg_mgdl != null ? String(vitals.fpg_mgdl) : "",
  });

  // Debug modal state
  const [debugOpen, setDebugOpen] = useState(false);
  const [lastApiResponse, setLastApiResponse] = useState<unknown>(null);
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

  // Stream live sensor scan progress if station emits events
  useEffect(() => {
    if (!station.scan || !running) return;
    const pct = Math.round((station.scan.progress || 0) * 100);
    if (pct > 0) {
      setElapsedSec(
        Math.min(
          GLUCOSE_DURATION_SEC,
          Math.round((pct / 100) * GLUCOSE_DURATION_SEC),
        ),
      );
    }
    if (station.scan.message) setStatusMsg(station.scan.message);
    appendLog("station.scan", station.scan);
  }, [station.scan, running]);

  // ~30s timer once started
  useEffect(() => {
    if (!running) return;

    const timer = setInterval(() => {
      setElapsedSec((prev) => {
        if (prev >= GLUCOSE_DURATION_SEC) return GLUCOSE_DURATION_SEC;
        return prev + 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [running]);

  const handleStart = async () => {
    if (running) return;
    setHasStarted(true);
    setRunning(true);
    setElapsedSec(0);
    setInputError("");
    setIsError(false);
    setStatusMsg(`កំពុងអានទិន្នន័យពីសេនស័រ... (0s / ${GLUCOSE_DURATION_SEC}s)`);

    const url = SCANS.vitals?.url ?? "/api/vitals/start";
    appendLog(`POST ${url} (30s window)`, {
      online: station.st?.device.online,
    });

    try {
      const r = await stationCall("POST", url);
      setLastApiResponse(r);
      appendLog(`POST ${url} (response)`, r);
      if (!alive.current) return;

      if (r.ok && r.json?.result) {
        const resObj = r.json.result;
        const nextSpo2 = resObj.spo2_percent ?? resObj.spo2;
        // The vitals scan also measures heart rate; keep it for the report.
        const nextHr = resObj.heart_rate_bpm ?? resObj.heartRate;
        if (typeof nextHr === "number") updateVitals({ heart_rate_bpm: nextHr });
        const nextGlucose =
          resObj.glucose_mgdl ??
          resObj.glucose ??
          resObj.rpg_mgdl ??
          resObj.fpg_mgdl;

        setValues((prev) => ({
          spo2_percent: nextSpo2 != null ? String(nextSpo2) : prev.spo2_percent,
          glucose_mgdl:
            nextGlucose != null ? String(nextGlucose) : prev.glucose_mgdl,
          rpg_mgdl:
            resObj.rpg_mgdl != null ? String(resObj.rpg_mgdl) : prev.rpg_mgdl,
          fpg_mgdl:
            resObj.fpg_mgdl != null ? String(resObj.fpg_mgdl) : prev.fpg_mgdl,
        }));
      }

      if (!r.ok) {
        setStatusMsg(
          r.json?.message ||
            r.json?.error ||
            "Sensor not returning data — enter SpO2 & Glucose manually below",
        );
      } else {
        setStatusMsg(
          "Scan finished/active — verify or enter SpO2 & Glucose below",
        );
      }
      station.refresh();
    } catch (err) {
      if (!alive.current) return;
      setIsError(true);
      setStatusMsg("Sensor unreachable — enter SpO2 & Glucose manually below");
      appendLog(`POST ${url} (error)`, String(err));
    } finally {
      if (alive.current) setRunning(false);
    }
  };

  const handleStop = async () => {
    setRunning(false);
    appendLog("POST /api/vitals/stop", null);
    try {
      const r = await stationCall("POST", "/api/vitals/stop");
      setLastApiResponse(r);
      appendLog("POST /api/vitals/stop (response)", r);
      station.refresh();
    } catch (err) {
      appendLog("POST /api/vitals/stop (error)", String(err));
    }
  };

  const parseNumOrNull = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  const validateAndBuildVitals = () => {
    const spo2 = parseNumOrNull(values.spo2_percent);
    const glucose = parseNumOrNull(values.glucose_mgdl);
    // const rpg = parseNumOrNull(values.rpg_mgdl);
    // const fpg = parseNumOrNull(values.fpg_mgdl);

    if ([spo2, glucose].some((v) => v !== null && Number.isNaN(v))) {
      setInputError("Please enter valid numeric values");
      return null;
    }

    if (spo2 !== null && (spo2 < 50 || spo2 > 100)) {
      setInputError("SpO2 must be between 50% and 100%");
      return null;
    }

    if (glucose !== null && (glucose < 20 || glucose > 600)) {
      setInputError("Glucose must be between 20 and 600 mg/dL");
      return null;
    }

    // if (rpg !== null && (rpg < 20 || rpg > 600)) {
    //   setInputError("RPG must be between 20 and 600 mg/dL");
    //   return null;
    // }

    // if (fpg !== null && (fpg < 20 || fpg > 600)) {
    //   setInputError("FPG must be between 20 and 600 mg/dL");
    //   return null;
    // }

    setInputError("");

    const effectiveGlucose = glucose ?? undefined;
    // const effectiveGlucose = glucose ?? rpg ?? fpg ?? undefined;

    return {
      spo2_percent: spo2 ?? undefined,
      glucose_mgdl: effectiveGlucose,
      // rpg_mgdl: rpg ?? (glucose !== null ? glucose : undefined),
      // fpg_mgdl: fpg ?? undefined,
    };
  };

  const handleSaveInputs = () => {
    const built = validateAndBuildVitals();
    if (!built) return;

    updateVitals(built as Record<string, any>);
    setStepStatus("vitals", "done");
    setIsError(false);
    setStatusMsg("បានរក្សាទុក SpO2 និង Glucose — សូមចុចវិភាគ (Saved)");
    appendLog("saveGlucoseAndSpo2", built);
  };

  const handleSkip = () => {
    if (running) return;
    setValues({
      spo2_percent: "",
      glucose_mgdl: "",
      rpg_mgdl: "",
      fpg_mgdl: "",
    });
    setInputError("");
    setIsError(false);
    updateVitals({
      spo2_percent: undefined,
      rpg_mgdl: undefined,
      fpg_mgdl: undefined,
      glucose_mgdl: undefined,
    } as Record<string, any>);
    setStepStatus("vitals", "skipped");
    appendLog("skipStep3", null);
    navigate("/payment");
  };

  const handleNext = () => {
    if (vitalsStatus !== "done" && vitalsStatus !== "skipped") {
      const built = validateAndBuildVitals();
      if (!built) {
        setHasStarted(true);
        return;
      }
      updateVitals(built as Record<string, any>);
      setStepStatus("vitals", "done");
      appendLog("saveAndAnalyze", built);
    }
    navigate("/payment");
  };

  const isComplete = vitalsStatus === "done" || vitalsStatus === "skipped";
  const progressPct = isComplete
    ? 100
    : Math.min(100, Math.round((elapsedSec / GLUCOSE_DURATION_SEC) * 100));

  const footerText = isComplete
    ? "ការអានទិន្នន័យបានបញ្ចប់ (Complete) — សូមចុចវិភាគ (Please click Analyze)"
    : running
      ? `កំពុងដំណើរការអានទិន្នន័យពីសេនស័រ... ${elapsedSec}s / ${GLUCOSE_DURATION_SEC}s (${progressPct}%)`
      : statusMsg ||
        "ចុច 'ចាប់ផ្តើម (Start 30s)' ដើម្បីចាប់ផ្តើម និងបញ្ចូល SpO2 / Glucose";

  return (
    <div className="flex flex-col h-full bg-slate-50 relative font-['Noto_Sans_Khmer',sans-serif]">
      {/* Top Navigation */}
      <div className="absolute top-6 left-6 z-10 flex justify-between items-center w-[calc(100%-3rem)] gap-3">
        <button
          type="button"
          onClick={() => navigate("/instructions/2")}
          disabled={running}
          className="flex items-center space-x-2 text-teal-800 bg-white/80 backdrop-blur px-4 py-2 rounded-lg shadow-sm font-bold active:scale-95 transition-transform disabled:opacity-50"
        >
          <ArrowLeft size={24} />
          <span>ត្រឡប់ក្រោយ</span>
        </button>

        {/* Step Indicator */}
        <div className="flex items-center space-x-2 bg-white/80 backdrop-blur px-4 py-2 rounded-lg shadow-sm">
          <span className="w-8 h-8 bg-teal-200 text-teal-700 rounded-full flex items-center justify-center font-bold text-sm">
            ✓
          </span>
          <div className="w-8 h-1 bg-teal-200 rounded" />
          <span className="w-8 h-8 bg-teal-200 text-teal-700 rounded-full flex items-center justify-center font-bold text-sm">
            ✓
          </span>
          <div className="w-8 h-1 bg-teal-200 rounded" />
          <span className="w-8 h-8 bg-teal-600 text-white rounded-full flex items-center justify-center font-bold text-sm">
            ៣
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* <button
            type="button"
            onClick={() => setDebugOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold shadow-sm active:scale-95 transition-all"
            title="Verify glucose & SpO2 data"
          >
            <Bug size={16} />
            <span>Debug Data</span>
          </button> */}

          <button
            type="button"
            onClick={handleNext}
            disabled={(!hasStarted && !isComplete) || running}
            className={`flex items-center space-x-2 px-6 py-2 rounded-lg shadow-sm font-bold transition-all min-w-[180px] justify-center ${
              (hasStarted || isComplete) && !running
                ? "text-white bg-teal-600 hover:bg-teal-700 active:scale-95 animate-pulse"
                : "text-slate-400 bg-slate-300 cursor-not-allowed opacity-80"
            }`}
          >
            <span>វិភាគ (Analyze)</span>
            <ArrowRight size={24} />
          </button>
        </div>
      </div>

      {/* Header */}
      <div className="pt-24 pb-4 px-8 text-center bg-white shadow-sm z-0">
        <h1 className="font-['Moul'] text-3xl text-teal-900 mb-2">
          ការណែនាំអំពីរបៀបវាស់វែងសុខភាព
        </h1>
        <p className="text-xl text-slate-500">
          Instructions for Health Measurements — Step 3 of 3 (Glucose &amp;
          SpO2)
        </p>
      </div>

      {/* Single Center Card (Old Optical PPG/Glucose UI + Post-Start Inputs) */}
      <div className="flex-1 p-6 flex items-center justify-center overflow-y-auto">
        <motion.div
          className="bg-white rounded-3xl shadow-xl border-2 border-blue-100 p-7 sm:p-9 flex flex-col items-center text-center max-w-xl w-full relative overflow-hidden"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4 }}
        >
          {/* Outer glow pulse rings */}
          <motion.div
            className="absolute w-56 h-56 rounded-full border-4 border-blue-200 pointer-events-none"
            animate={{ scale: [1, 1.12, 1], opacity: [0.6, 0.2, 0.6] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute w-44 h-44 rounded-full border-4 border-blue-300 pointer-events-none"
            animate={{ scale: [1.12, 1, 1.12], opacity: [0.2, 0.7, 0.2] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Finger + Sensor illustration */}
          <div className="w-32 h-32 bg-blue-50 rounded-full flex items-center justify-center mb-4 shadow-inner relative z-10">
            <svg
              viewBox="0 0 80 80"
              width="68"
              height="68"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <ellipse
                cx="40"
                cy="62"
                rx="24"
                ry="10"
                fill="#93C5FD"
                opacity="0.8"
              />
              <motion.ellipse
                cx="40"
                cy="62"
                rx="14"
                ry="6"
                fill="#3B82F6"
                opacity="0.6"
              />
              <ellipse
                cx="40"
                cy="62"
                rx="8"
                ry="4"
                fill="#60A5FA"
                opacity="0.9"
              />
              <rect
                x="30"
                y="20"
                width="20"
                height="42"
                rx="10"
                fill="#FBBF99"
              />
              <ellipse cx="40" cy="20" rx="10" ry="10" fill="#FBBF99" />
              <rect
                x="33"
                y="22"
                width="14"
                height="10"
                rx="6"
                fill="#FDE68A"
                opacity="0.7"
              />
            </svg>
            <motion.div
              className="absolute w-16 h-16 bg-blue-400 rounded-full blur-2xl opacity-30"
              animate={{ scale: [1, 1.6, 1], opacity: [0.2, 0.5, 0.2] }}
              transition={{ duration: 1.4, repeat: Infinity }}
            />
          </div>

          <h3 className="font-['Moul'] text-2xl sm:text-3xl text-teal-900 mb-1.5 z-10 leading-relaxed">
            ៣. ដាក់ចុងម្រាមដៃ
          </h3>
          <p className="text-lg sm:text-xl text-blue-700 font-bold mb-1 z-10">
            លើឧបករណ៍វាស់ជាតិស្ករ និង SpO2 (មិនចាក់ម្ជុល)
          </p>
          <p className="text-sm text-slate-500 mb-4 z-10">
            Place fingertip gently on the optical sensor — No needles (
            {GLUCOSE_DURATION_SEC}s window)
          </p>

          {/* Start / Stop / Skip Controls */}
          <div className="flex items-center gap-2.5 w-full z-10">
            <button
              type="button"
              onClick={handleStart}
              disabled={running}
              className="flex-1 py-3 px-4 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white font-bold rounded-2xl shadow-lg shadow-teal-700/20 flex items-center justify-center gap-2 transition-all disabled:opacity-40"
            >
              <Play size={18} className="fill-white" />
              <span>
                {running
                  ? `កំពុងអាន (${elapsedSec}s / ${GLUCOSE_DURATION_SEC}s)`
                  : hasStarted
                    ? `វាស់ម្តងទៀត (${GLUCOSE_DURATION_SEC}s)`
                    : `ចាប់ផ្តើម (Start ${GLUCOSE_DURATION_SEC}s)`}
              </span>
            </button>

            {running && (
              <button
                type="button"
                onClick={handleStop}
                className="px-4 py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-2xl flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <Square size={16} />
                <span>Stop</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSkip}
              disabled={running}
              className="px-4 py-3 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-2xl flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-40"
            >
              <SkipForward size={18} />
              <span>រំលង</span>
            </button>
          </div>

          {/* Manual Inputs Shown After User Clicks Start */}
          {hasStarted && (
            <div className="w-full mt-4 pt-4 border-t border-slate-200 text-left z-10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-teal-900">
                  បញ្ចូលទិន្នន័យ (SpO2 &amp; Glucose):
                </span>
                {inputError && (
                  <span className="text-[11px] font-semibold text-rose-600">
                    {inputError}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    SpO2 (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="98"
                    value={values.spo2_percent}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        spo2_percent: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-900 focus:bg-white focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Glucose (mg/dL)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="95"
                    value={values.glucose_mgdl}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        glucose_mgdl: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-900 focus:bg-white focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    RPG (mg/dL)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="Random glucose"
                    value={values.rpg_mgdl}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        rpg_mgdl: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-900 focus:bg-white focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    FPG (mg/dL)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="Fasting glucose"
                    value={values.fpg_mgdl}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        fpg_mgdl: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-900 focus:bg-white focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  onClick={handleSaveInputs}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all"
                >
                  <CheckCircle2 size={14} />
                  <span>រក្សាទុក (Save)</span>
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>

      {/* Footer Sensor Status */}
      <div
        className={`py-4 px-8 flex items-center justify-center space-x-4 shadow-[0_-4px_10px_rgba(0,0,0,0.1)] transition-colors duration-500 z-10 ${
          isComplete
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
              strokeDashoffset={2 * Math.PI * 14 * (1 - progressPct / 100)}
              className="transition-all duration-150"
            />
          </svg>
          {isComplete && (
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
                <span>Step 3 Glucose &amp; SpO2 Verification Modal</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDebugLogs([]);
                    setLastApiResponse(null);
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
                    1. Vitals Store &amp; Draft
                  </p>
                  <pre className="text-[11px] text-slate-300 overflow-x-auto">
                    {JSON.stringify(
                      {
                        hasStarted,
                        running,
                        elapsedSec,
                        vitalsStatus,
                        draftValues: values,
                        storedVitals: {
                          spo2_percent: vitals.spo2_percent,
                          glucose_mgdl: (vitals as Record<string, unknown>)
                            .glucose_mgdl,
                          rpg_mgdl: vitals.rpg_mgdl,
                          fpg_mgdl: vitals.fpg_mgdl,
                        },
                      },
                      null,
                      2,
                    )}
                  </pre>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <p className="text-amber-300 font-bold mb-1.5">
                    2. Last Station Response
                  </p>
                  <pre className="text-[11px] text-emerald-300 overflow-x-auto max-h-44">
                    {JSON.stringify(lastApiResponse ?? null, null, 2)}
                  </pre>
                </div>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-sky-400 font-bold mb-2">
                  3. Event Log ({debugLogs.length})
                </p>
                {debugLogs.length === 0 ? (
                  <p className="text-slate-500">
                    No events logged yet. Click Start to begin and reveal SpO2
                    &amp; Glucose inputs.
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
