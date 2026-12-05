import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  HeartPulse,
  Bug,
  Play,
  Square,
  SkipForward,
  X,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { motion } from "motion/react";
import { BP_LIMITS, stationCall } from "../../../services/stationApi";
import { useCheckupStore, type VitalsData } from "../../stores/useCheckupStore";
import { useStation } from "../hooks/useStation";

type BpField = keyof typeof BP_LIMITS;

const BP_DURATION_SEC = 30;

interface DebugEntry {
  time: string;
  event: string;
  payload: unknown;
}

const fmtInt = (v: number | null | undefined) =>
  v == null || Number.isNaN(Number(v)) ? "--" : String(Math.round(Number(v)));

export function InstructionScreen2() {
  const navigate = useNavigate();
  const station = useStation();

  const vitals = useCheckupStore((s) => s.vitals);
  const status = useCheckupStore((s) => s.stepStatus.bp);
  const updateVitals = useCheckupStore((s) => s.updateVitals);
  const setStepStatus = useCheckupStore((s) => s.setStepStatus);

  const [values, setValues] = useState<Record<BpField, string>>({
    systolic: vitals.systolic_mmhg != null ? String(vitals.systolic_mmhg) : "",
    diastolic:
      vitals.diastolic_mmhg != null ? String(vitals.diastolic_mmhg) : "",
    pulse: vitals.pulse_bpm != null ? String(vitals.pulse_bpm) : "",
  });

  const [starting, setStarting] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [inputError, setInputError] = useState("");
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

  const bpDevice = station.st?.device.bp;
  const isMeasuring = starting || Boolean(bpDevice?.measuring);
  const isComplete = status === "done" || status === "skipped";

  // ~30s timer while BP monitor is starting/measuring
  useEffect(() => {
    if (!isMeasuring) {
      setElapsedSec(0);
      return;
    }

    const interval = setInterval(() => {
      setElapsedSec((prev) => {
        if (prev >= BP_DURATION_SEC) return BP_DURATION_SEC;
        return prev + 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isMeasuring]);

  const handleStart = async () => {
    if (isMeasuring) return;
    setStarting(true);
    setElapsedSec(0);
    setInputError("");
    setIsError(false);
    setStatusMsg(
      `កំពុងវាស់សម្ពាធឈាម... សូមអង្គុយស្ងៀម (0s / ${BP_DURATION_SEC}s)`,
    );
    appendLog("POST /api/bp/start (30s)", {
      online: station.st?.device.online,
    });

    try {
      const res = await stationCall("POST", "/api/bp/start");
      setLastRawResponse(res);
      appendLog("POST /api/bp/start (response)", res);

      if (!alive.current) return;

      if (res.ok && res.json?.result) {
        const r = res.json.result;
        const nextSys = r.systolic_mmhg ?? r.systolic;
        const nextDia = r.diastolic_mmhg ?? r.diastolic;
        const nextPul = r.pulse_bpm ?? r.pulse;

        setValues({
          systolic: nextSys != null ? String(nextSys) : values.systolic,
          diastolic: nextDia != null ? String(nextDia) : values.diastolic,
          pulse: nextPul != null ? String(nextPul) : values.pulse,
        });

        const patch: Partial<VitalsData> = {};
        if (nextSys != null) patch.systolic_mmhg = Number(nextSys);
        if (nextDia != null) patch.diastolic_mmhg = Number(nextDia);
        if (nextPul != null) patch.pulse_bpm = Number(nextPul);

        if (Object.keys(patch).length > 0) {
          updateVitals(patch);
        }
        if (nextSys != null && nextDia != null && nextPul != null) {
          setStepStatus("bp", "done");
          setStatusMsg("សម្ពាធឈាមបានរក្សាទុក — សូមចុចបន្ត (BP saved)");
        } else {
          setStatusMsg(
            "សូមបញ្ចូលតម្លៃ SYS, DIA, PUL ពីម៉ាស៊ីន (Enter SYS, DIA, PUL)",
          );
        }
      } else {
        setStatusMsg(
          res.json?.message ||
            res.json?.error ||
            "សូមបញ្ចូលតម្លៃ SYS, DIA, PUL ដោយដៃ (Enter BP manually)",
        );
      }

      station.refresh();
    } catch (err) {
      if (!alive.current) return;
      setIsError(true);
      setStatusMsg("Connection error — enter SYS, DIA, PUL manually");
      appendLog("POST /api/bp/start (error)", String(err));
    } finally {
      if (alive.current) setStarting(false);
    }
  };

  const handleStop = async () => {
    appendLog("POST /api/bp/stop", null);
    try {
      const res = await stationCall("POST", "/api/bp/stop");
      setLastRawResponse(res);
      appendLog("POST /api/bp/stop (response)", res);
      setStarting(false);
      setStatusMsg("បានបញ្ឈប់ការវាស់សម្ពាធឈាម (BP stopped)");
      station.refresh();
    } catch (err) {
      appendLog("POST /api/bp/stop (error)", String(err));
    }
  };

  const parseBpInputs = (): {
    systolic_mmhg: number;
    diastolic_mmhg: number;
    pulse_bpm: number;
  } | null => {
    const out = {} as Record<BpField, number>;
    for (const [field, [lo, hi]] of Object.entries(BP_LIMITS) as [
      BpField,
      number[],
    ][]) {
      const raw = values[field].trim();
      const num = Number(raw);
      if (raw === "" || !Number.isInteger(num) || num < lo || num > hi) {
        setInputError(
          `${field.toUpperCase()} must be a whole number (${lo}-${hi})`,
        );
        return null;
      }
      out[field] = num;
    }

    if (out.systolic <= out.diastolic) {
      setInputError("SYS must be higher than DIA");
      return null;
    }

    setInputError("");
    return {
      systolic_mmhg: out.systolic,
      diastolic_mmhg: out.diastolic,
      pulse_bpm: out.pulse,
    };
  };

  const handleSaveBp = () => {
    const parsed = parseBpInputs();
    if (!parsed) return;

    updateVitals(parsed);
    setStepStatus("bp", "done");
    setIsError(false);
    setStatusMsg(
      `បានរក្សាទុក: SYS ${parsed.systolic_mmhg} / DIA ${parsed.diastolic_mmhg} mmHg, PUL ${parsed.pulse_bpm} /min`,
    );
    appendLog("saveBP", parsed);
  };

  const handleSkip = () => {
    if (isMeasuring) return;
    setValues({ systolic: "", diastolic: "", pulse: "" });
    setInputError("");
    setIsError(false);
    updateVitals({
      systolic_mmhg: undefined,
      diastolic_mmhg: undefined,
      pulse_bpm: undefined,
    });
    setStepStatus("bp", "skipped");
    setStatusMsg("បានរំលង (Skipped)");
    appendLog("skipBP", null);
    navigate("/instructions/3");
  };

  const handleNext = () => {
    if (status === "done" || status === "skipped") {
      navigate("/instructions/3");
      return;
    }
    const parsed = parseBpInputs();
    if (!parsed) return;
    updateVitals(parsed);
    setStepStatus("bp", "done");
    appendLog("saveBP & next", parsed);
    navigate("/instructions/3");
  };

  const progressPct =
    status === "done"
      ? 100
      : isMeasuring
        ? Math.min(100, Math.round((elapsedSec / BP_DURATION_SEC) * 100))
        : 0;

  const canGoNext =
    status === "done" ||
    status === "skipped" ||
    (values.systolic.trim() !== "" &&
      values.diastolic.trim() !== "" &&
      values.pulse.trim() !== "");

  const footerMessage =
    status === "done"
      ? "សម្ពាធឈាមបានរក្សាទុក — សូមចុចបន្ត (BP saved — please click Next)"
      : isMeasuring
        ? `កំពុងដំណើរការវាស់សម្ពាធឈាម... ${Math.min(elapsedSec, BP_DURATION_SEC)}s / ${BP_DURATION_SEC}s (${progressPct}%)`
        : statusMsg ||
          "ចុច 'ចាប់ផ្តើម (Start 30s)' ឬបញ្ចូល SYS, DIA, PUL ដោយដៃ";

  return (
    <div className="flex flex-col h-full bg-slate-50 relative font-['Noto_Sans_Khmer',sans-serif]">
      {/* Top Navigation */}
      <div className="absolute top-6 left-6 z-10 flex justify-between items-center w-[calc(100%-3rem)] gap-3">
        <button
          type="button"
          onClick={() => navigate("/instructions/1")}
          disabled={isMeasuring}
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
          <span className="w-8 h-8 bg-teal-600 text-white rounded-full flex items-center justify-center font-bold text-sm">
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
            title="Verify BP sensor & store data"
          >
            <Bug size={16} />
            <span>Debug Data</span>
          </button> */}

          <button
            type="button"
            onClick={handleNext}
            disabled={!canGoNext || isMeasuring}
            className={`flex items-center space-x-2 px-6 py-2 rounded-lg shadow-sm font-bold transition-all min-w-[180px] justify-center ${
              canGoNext && !isMeasuring
                ? "text-white bg-teal-600 hover:bg-teal-700 active:scale-95 animate-pulse"
                : "text-slate-400 bg-slate-300 cursor-not-allowed opacity-80"
            }`}
          >
            <span>បន្តទៅមុខ (Next)</span>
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
          Instructions for Health Measurements — Step 2 of 3 (Blood Pressure)
        </p>
      </div>

      {/* Single Center Card (Kept Heart/Pulse Visual Style) */}
      <div className="flex-1 p-6 flex items-center justify-center overflow-y-auto">
        <motion.div
          className="bg-white rounded-3xl shadow-xl border-2 border-rose-100 p-7 sm:p-9 flex flex-col items-center text-center max-w-lg w-full relative overflow-hidden"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4 }}
        >
          {/* Outer pulse rings */}
          <motion.div
            className="absolute w-56 h-56 rounded-full border-4 border-rose-200 pointer-events-none"
            animate={{ scale: [1, 1.12, 1], opacity: [0.6, 0.2, 0.6] }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute w-44 h-44 rounded-full border-4 border-rose-300 pointer-events-none"
            animate={{ scale: [1.12, 1, 1.12], opacity: [0.2, 0.6, 0.2] }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Heart & Cuff Pulse Ring Icon */}
          <div className="w-28 h-28 bg-rose-50 rounded-full flex items-center justify-center mb-4 shadow-inner relative z-10">
            <HeartPulse size={54} className="text-rose-500" />
            <motion.div
              className="absolute inset-3 border-4 border-dashed border-rose-300 rounded-full"
              animate={{ rotate: 360 }}
              transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
            />
          </div>

          <h3 className="font-['Moul'] text-2xl text-teal-900 mb-1 z-10 leading-relaxed">
            ២. វាស់សម្ពាធឈាម
          </h3>
          <p className="text-base text-rose-700 font-bold mb-0.5 z-10">
            ពាក់ខ្សែវាស់ ហើយអង្គុយស្ងៀម (SYS / DIA / PUL)
          </p>
          <p className="text-xs text-slate-500 mb-3 z-10">
            Press Start ({BP_DURATION_SEC}s) or type SYS, DIA, and PUL from the
            monitor
          </p>

          {/* Saved / Live Summary Readout */}
          <div className="grid grid-cols-3 gap-2 w-full bg-rose-50/50 border border-rose-100 rounded-2xl p-2.5 mb-3 z-10">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                SYS
              </span>
              <span className="text-xl font-black text-rose-900 tabular-nums">
                {fmtInt(
                  values.systolic
                    ? Number(values.systolic)
                    : vitals.systolic_mmhg,
                )}
                <span className="text-[10px] font-semibold text-slate-400 ml-0.5">
                  mmHg
                </span>
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                DIA
              </span>
              <span className="text-xl font-black text-rose-900 tabular-nums">
                {fmtInt(
                  values.diastolic
                    ? Number(values.diastolic)
                    : vitals.diastolic_mmhg,
                )}
                <span className="text-[10px] font-semibold text-slate-400 ml-0.5">
                  mmHg
                </span>
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                PUL
              </span>
              <span className="text-xl font-black text-rose-900 tabular-nums">
                {fmtInt(values.pulse ? Number(values.pulse) : vitals.pulse_bpm)}
                <span className="text-[10px] font-semibold text-slate-400 ml-0.5">
                  /min
                </span>
              </span>
            </div>
          </div>

          {/* SYS / DIA / PUL Input Row */}
          <div className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 mb-3 text-left z-10">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-bold text-teal-900">
                បញ្ចូលតម្លៃ (SYS, DIA, PUL):
              </span>
              {inputError && (
                <span className="text-[11px] font-semibold text-rose-600">
                  {inputError}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  SYS (mmHg)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="120"
                  value={values.systolic}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, systolic: e.target.value }))
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  DIA (mmHg)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="80"
                  value={values.diastolic}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      diastolic: e.target.value,
                    }))
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  PUL (/min)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="72"
                  value={values.pulse}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, pulse: e.target.value }))
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 mt-2">
              <span className="text-[11px] text-slate-400">
                Status:{" "}
                <strong className="text-slate-600">
                  {status ?? "pending"}
                </strong>
              </span>
              <button
                type="button"
                onClick={handleSaveBp}
                className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1 active:scale-95 transition-all"
              >
                <CheckCircle2 size={14} />
                <span>រក្សាទុក (Save BP)</span>
              </button>
            </div>
          </div>

          {/* Start / Stop / Skip Controls */}
          <div className="flex items-center gap-2 w-full z-10">
            <button
              type="button"
              onClick={handleStart}
              disabled={isMeasuring}
              className="flex-1 py-3 px-4 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white font-bold rounded-2xl shadow-lg shadow-teal-700/20 flex items-center justify-center gap-2 transition-all disabled:opacity-40"
            >
              <Play size={18} className="fill-white" />
              <span>
                {isMeasuring
                  ? `កំពុងអាន (${Math.min(elapsedSec, BP_DURATION_SEC)}s / ${BP_DURATION_SEC}s)`
                  : `ចាប់ផ្តើម (Start ${BP_DURATION_SEC}s)`}
              </span>
            </button>

            {isMeasuring && (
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
              disabled={isMeasuring}
              className="px-4 py-3 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-2xl flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-40"
            >
              <SkipForward size={18} />
              <span>រំលង</span>
            </button>
          </div>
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
              className="transition-all duration-100"
            />
          </svg>
          {isComplete && (
            <span className="absolute inset-0 flex items-center justify-center font-bold text-[10px]">
              ✓
            </span>
          )}
        </div>
        <span className="text-base sm:text-lg font-bold">{footerMessage}</span>
      </div>

      {/* Debug Verification Modal */}
      {debugOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 font-mono text-xs">
          <div className="bg-slate-900 text-slate-100 border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-800 border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-300 font-bold">
                <Bug size={16} />
                <span>Blood Pressure Verification Modal</span>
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
                    1. BP State &amp; Vitals Store
                  </p>
                  <pre className="text-[11px] text-slate-300 overflow-x-auto">
                    {JSON.stringify(
                      {
                        reachable: station.reachable,
                        deviceOnline: station.st?.device?.online ?? null,
                        bpDeviceMeasuring: Boolean(bpDevice?.measuring),
                        elapsedSec,
                        durationLimitSec: BP_DURATION_SEC,
                        bpStatus: status,
                        draftValues: values,
                        storedVitals: {
                          systolic_mmhg: vitals.systolic_mmhg,
                          diastolic_mmhg: vitals.diastolic_mmhg,
                          pulse_bpm: vitals.pulse_bpm,
                        },
                      },
                      null,
                      2,
                    )}
                  </pre>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <p className="text-amber-300 font-bold mb-1.5">
                    2. Last BP API Response
                  </p>
                  <pre className="text-[11px] text-emerald-300 overflow-x-auto max-h-44">
                    {JSON.stringify(lastRawResponse ?? null, null, 2)}
                  </pre>
                </div>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-sky-400 font-bold mb-2">
                  3. Live Telemetry &amp; Action Log ({debugLogs.length})
                </p>
                {debugLogs.length === 0 ? (
                  <p className="text-slate-500">
                    No BP events logged yet. Click Start (30s) or enter
                    SYS/DIA/PUL to verify data.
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
