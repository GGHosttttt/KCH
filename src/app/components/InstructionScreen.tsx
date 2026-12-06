import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  Play,
  Square,
  SkipForward,
  CheckCircle2,
} from "lucide-react";
import { motion } from "motion/react";
import { SCANS, stationCall } from "../../../services/stationApi";
import { useCheckupStore } from "../../stores/useCheckupStore";
import { useStation } from "../hooks/useStation";

const GLUCOSE_DURATION_SEC = 30;

export function InstructionScreen() {
  const navigate = useNavigate();
  const station = useStation();

  const vitals = useCheckupStore((s) => s.vitals);
  const vitalsStatus = useCheckupStore((s) => s.stepStatus.vitals);
  const updateVitals = useCheckupStore((s) => s.updateVitals);
  const setStepStatus = useCheckupStore((s) => s.setStepStatus);

  const vRecord = vitals as Record<string, unknown>;
  const isFasting = Boolean(vRecord.is_fasting);

  const existingGlucose =
    (isFasting ? vitals.fpg_mgdl : vitals.rpg_mgdl) ??
    vitals.fpg_mgdl ??
    vitals.rpg_mgdl ??
    (vRecord.glucose_mgdl as number | undefined);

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
  });

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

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

  const handleToggleFasting = (nextFasting: boolean) => {
    updateVitals({ is_fasting: nextFasting } as Record<string, unknown>);
  };

  const handleStart = async () => {
    if (running) return;
    setHasStarted(true);
    setRunning(true);
    setElapsedSec(0);
    setInputError("");
    setIsError(false);
    setStatusMsg(`កំពុងអានទិន្នន័យពីសេនស័រ... (0s / ${GLUCOSE_DURATION_SEC}s)`);

    const url = SCANS.vitals?.url ?? "/api/vitals/start";

    try {
      const r = await stationCall("POST", url);
      if (!alive.current) return;

      if (r.ok && r.json?.result) {
        const resObj = r.json.result;
        const nextSpo2 = resObj.spo2_percent ?? resObj.spo2;
        const nextHr = resObj.heart_rate_bpm ?? resObj.heartRate;
        if (typeof nextHr === "number") {
          updateVitals({ heart_rate_bpm: nextHr });
        }
        const nextGlucose =
          resObj.glucose_mgdl ??
          resObj.glucose ??
          (isFasting ? resObj.fpg_mgdl : resObj.rpg_mgdl) ??
          resObj.fpg_mgdl ??
          resObj.rpg_mgdl;

        setValues((prev) => ({
          spo2_percent: nextSpo2 != null ? String(nextSpo2) : prev.spo2_percent,
          glucose_mgdl:
            nextGlucose != null ? String(nextGlucose) : prev.glucose_mgdl,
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
    } catch {
      if (!alive.current) return;
      setIsError(true);
      setStatusMsg("Sensor unreachable — enter SpO2 & Glucose manually below");
    } finally {
      if (alive.current) setRunning(false);
    }
  };

  const handleStop = async () => {
    setRunning(false);
    try {
      await stationCall("POST", "/api/vitals/stop");
      station.refresh();
    } catch {
      // ignore stop errors when offline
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

    setInputError("");

    const fpgVal = glucose !== null && isFasting ? glucose : undefined;
    const rpgVal = glucose !== null && !isFasting ? glucose : undefined;

    return {
      spo2_percent: spo2 ?? undefined,
      is_fasting: isFasting,
      fpg_mgdl: fpgVal,
      rpg_mgdl: rpgVal,
      glucose_mgdl: glucose ?? undefined,
    };
  };

  const handleSaveInputs = () => {
    const built = validateAndBuildVitals();
    if (!built) return;

    updateVitals(built as Record<string, unknown>);
    setStepStatus("vitals", "done");
    setIsError(false);
    setStatusMsg(
      `បានរក្សាទុក SpO2 និង ${isFasting ? "FPG" : "RPG"} — សូមចុចបន្ត (Saved)`,
    );
  };

  const handleSkip = () => {
    if (running) return;
    setValues({
      spo2_percent: "",
      glucose_mgdl: "",
    });
    setInputError("");
    setIsError(false);
    updateVitals({
      spo2_percent: undefined,
      rpg_mgdl: undefined,
      fpg_mgdl: undefined,
      glucose_mgdl: undefined,
    } as Record<string, unknown>);
    setStepStatus("vitals", "skipped");
    navigate("/instructions/2");
  };

  const handleNext = () => {
    if (vitalsStatus !== "done" && vitalsStatus !== "skipped") {
      const built = validateAndBuildVitals();
      if (!built) {
        setHasStarted(true);
        return;
      }
      updateVitals(built as Record<string, unknown>);
      setStepStatus("vitals", "done");
    }
    navigate("/instructions/2");
  };

  const isComplete = vitalsStatus === "done" || vitalsStatus === "skipped";
  const progressPct = isComplete
    ? 100
    : Math.min(100, Math.round((elapsedSec / GLUCOSE_DURATION_SEC) * 100));

  const footerText = isComplete
    ? "ការអានទិន្នន័យបានបញ្ចប់ (Complete) — សូមចុចបន្ត (Please click Next)"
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
          onClick={() => navigate("/handwash")}
          disabled={running}
          className="flex items-center space-x-2 text-teal-800 bg-white/80 backdrop-blur px-4 py-2 rounded-lg shadow-sm font-bold active:scale-95 transition-transform disabled:opacity-50"
        >
          <ArrowLeft size={24} />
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

        <button
          type="button"
          onClick={handleNext}
          disabled={(!hasStarted && !isComplete) || running}
          className={`flex items-center space-x-2 px-6 py-2 rounded-lg shadow-sm font-bold transition-all min-w-[175px] justify-center ${
            (hasStarted || isComplete) && !running
              ? "text-white bg-teal-600 hover:bg-teal-700 active:scale-95 animate-pulse"
              : "text-slate-400 bg-slate-300 cursor-not-allowed opacity-80"
          }`}
        >
          <span>បន្តទៅមុខ (Next)</span>
          <ArrowRight size={22} />
        </button>
      </div>

      {/* Header */}
      <div className="pt-24 pb-4 px-8 text-center bg-white shadow-sm z-0">
        <h1 className="font-['Moul'] text-3xl text-teal-900 mb-2">
          ការណែនាំអំពីរបៀបវាស់វែងសុខភាព
        </h1>
        <p className="text-xl text-slate-500">
          Instructions for Health Measurements — Step 1 of 3 (Glucose &amp;
          SpO2)
        </p>
      </div>

      {/* Single Center Card */}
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
            ១. សូមបញ្ចូលតម្លៃ
          </h3>
          {/* <p className="text-lg sm:text-xl text-blue-700 font-bold mb-1 z-10">
            លើឧបករណ៍វាស់ជាតិស្ករ និង SpO2 (មិនចាក់ម្ជុល)
          </p>
          <p className="text-sm text-slate-500 mb-4 z-10">
            Place fingertip gently on the optical sensor — No needles (
            {GLUCOSE_DURATION_SEC}s window)
          </p> */}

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
            <div className="w-full mt-4 pt-4 border-t border-slate-200 text-left z-10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-teal-900">
                  ស្ថានភាពតមអាហារ (Fasting ≥ 8h):
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleFasting(true)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      isFasting
                        ? "bg-teal-600 text-white border-teal-600"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                    }`}
                  >
                    Fasting (FPG)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFasting(false)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      !isFasting
                        ? "bg-amber-600 text-white border-amber-600"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                    }`}
                  >
                    Non-fasting (RPG)
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-teal-900">
                  បញ្ចូលទិន្នន័យ (SpO2 &amp; {isFasting ? "FPG" : "RPG"}):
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
                    {isFasting
                      ? "FPG — Fasting Glucose (mg/dL)"
                      : "RPG — Random Glucose (mg/dL)"}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder={isFasting ? "95" : "120"}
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
    </div>
  );
}