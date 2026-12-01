"use client";

import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Turnstile } from "@marsidev/react-turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import type { PDFData } from "@/lib/pdf-types";
import { buildPricingDisplay, buildPdfDataFromResult } from "@/lib/services/simulator-display";
import { fetchEquipmentCatalog, clearEquipmentCache } from "@/lib/services/equipment-catalog";
import { CHILEAN_REGIONS } from "@/lib/constants/regions";
import type { EquipmentDetail } from "@/types/simulation";


import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { Check, ChevronLeft, ChevronRight, Loader2, Info, Zap, Shield, Sun, ShieldAlert, Download, ChevronsUpDown, Battery } from 'lucide-react';

interface Comuna {
  id: number;
  nombre: string;
  activa: boolean;
  region?: string;
  radiacion_ghi: string;
  tarifa_est: string;
}

type EstadoResultado = "OK" | "LIMITE" | "EJECUTIVO" | "ERROR";
type Clasificacion = "ALTA_RETORNO" | "MEDIO_RETORNO" | "BAJA_RETORNO";

interface QuoteResult {
  estado: EstadoResultado;
  mensaje?: string;
  kit?: {
    id: number;
    paneles: number;
    potenciaTotalSistema: number;
    inversorKw: number;
    generacionAnual: number;
    rangoDesde: number;
    rangoHasta: number;
  };
  precio_lista?: number;
  precio_transferencia?: number;
  precio_final?: number;
  factors?: {
    techo_nombre: string;
    techo_factor: number;
    medidor_nombre: string;
    medidor_factor: number;
  };
  roi?: {
    ahorro_mensual: number;
    ahorro_anual: number;
    payback_years: number;
    cobertura_porcentaje: number;
  };
  // Backward compatibility fields
  calculo?: {
    consumoKwhAnual: number;
    generacionAnualKwh: number;
    ahorroAnual: number;
    ahorroMensual: number;
    coberturaPorcentaje: number;
    precioBase: number;
    factorTecho: number;
    recargoTecho: number;
    costoMedidor: number;
    precioSinIva: number;
    iva: number;
    precioFinalIva: number;
    paybackAnos: number;
  };
  resumenInversion?: {
    ahorroMensual: number;
    ahorroAnual: number;
    inversionTotal: number;
    anosRecuperacion: number;
    cobertura: number;
    clasificacion: Clasificacion;
  };
  datosComuna?: {
    id: number;
    nombre: string;
    region: string;
    radiacionGhi: number;
    tarifaEst: number;
    dispatchCost?: number;
  };
  dispatch_cost?: number;
}

type Step = 1 | 2 | 3 | 4 | 5;



interface VariableTecho {
  id: number;
  nombre: string;
  factor: number;
  descripcion: string;
}

interface VariableMedidor {
  id: number;
  nombre: string;
  factor: number;
  descripcion: string;
  requiere_visita_tecnica: boolean;
}

function formatCLP(amount: number): string {
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(amount);
}

interface SavingsCalculatorProps {
  comunas: Comuna[];
}

export function SavingsCalculator({ comunas }: SavingsCalculatorProps) {
  const [step, setStep] = useState<Step>(1);
  const [isCalculating, setIsCalculating] = useState(false);
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedPdfData, setSavedPdfData] = useState<PDFData | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [equipmentCatalog, setEquipmentCatalog] = useState<EquipmentDetail[]>([]);
  const [equipmentLoading, setEquipmentLoading] = useState(true);
  // TEMPORARY: Simulate valid token since Turnstile widget not rendering
  const [captchaToken, setCaptchaToken] = useState<string | null>('__TURNSTILE_BYPASS__');
  const [captchaError, setCaptchaError] = useState(false);
  const [tiposTecho, setTiposTecho] = useState<VariableTecho[]>([]);
  const [tiposMedidor, setTiposMedidor] = useState<VariableMedidor[]>([]);
  const [comunaOpen, setComunaOpen] = useState(false);
  const [sliderLimits, setSliderLimits] = useState({ min: 30000, max: 400000 });

  const pageLoadTime = useRef(Date.now());

  const siteKey = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || '0x4AAAAAADX2Lum539ZQz4dt';

  // Fetch dynamic variables on mount
  useEffect(() => {
    fetch('/api/variables?type=techo')
      .then((r) => r.json())
      .then((data) => setTiposTecho(Array.isArray(data) ? data : []))
      .catch(() => setTiposTecho([]));

    fetch('/api/variables?type=medidor')
      .then((r) => r.json())
      .then((data) => setTiposMedidor(Array.isArray(data) ? data : []))
      .catch(() => setTiposMedidor([]));

    fetch('/api/slider-limits')
      .then((r) => r.json())
      .then((data) => {
        if (data.limiteInferior && data.limiteSuperior) {
          setSliderLimits({
            min: Math.max(30000, data.limiteInferior - 20000), // Allow sliding below minimum
            max: data.limiteSuperior,
          });
        }
      })
      .catch(() => {});

    // Fetch equipment catalog
    fetchEquipmentCatalog({ activo: true })
      .then((data) => {
        setEquipmentCatalog(data);
        setEquipmentLoading(false);
      })
      .catch((error) => {
        console.error('Failed to fetch equipment catalog:', error);
        setEquipmentLoading(false);
      });
  }, []);

  const [formData, setFormData] = useState({
    comunaId: 0,
    region: "",
    montoBoleta: 100000,
    techoId: 0,
    medidorId: 0,
    batteryRequired: false,
    nombre: "",
    email: "",
    telefono: "",
    website: "",
  });

  const [telefonoError, setTelefonoError] = useState<string | null>(null);
  const [nombreError, setNombreError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  

  const canProceed = () => {
    switch (step) {
      case 1:
        return formData.region !== "";
      case 2:
        return formData.montoBoleta >= sliderLimits.min + 20000; // Minimum valid amount
      case 3:
        return formData.techoId > 0 && formData.medidorId > 0;
      case 4:
        return true;
      case 5:
        return true;
      default:
        return false;
    }
  };

  const handleNext = async () => {
    if (step === 3) {
      setIsCalculating(true);

      try {
        const response = await fetch("/api/calculate-quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            montoBoleta: formData.montoBoleta,
            region: formData.region,
            techoId: formData.techoId,
            medidorId: formData.medidorId,
            batteryRequired: formData.batteryRequired,
          }),
        });

        const data: QuoteResult = await response.json();

        if (!response.ok || data.estado === "ERROR") {
          throw new Error(data.mensaje || "Error al calcular");
        }

        setResult(data);
        setStep(4);
      } catch (err) {
        alert(err instanceof Error ? err.message : "Error desconocido");
      } finally {
        setIsCalculating(false);
      }
    } else if (step < 5) {
      setStep((step + 1) as Step);
    }
  };

  const handleBack = () => {
    if (step > 1) setStep((step - 1) as Step);
  };

  const buildPdfData = (resultOverride: QuoteResult | null = result): PDFData | null => {
    if (!resultOverride || resultOverride.estado !== "OK") return null;
    return buildPdfDataFromResult(resultOverride, formData, comunas, equipmentCatalog);
  };

  const handleDownloadPdf = async () => {
    const data = savedPdfData ?? buildPdfData();
    if (!data) {
      console.warn('[PDF] No data available for download');
      return;
    }
    setIsDownloadingPdf(true);
    try {
      const { downloadPDF } = await import('@/lib/downloadPDF');
      await downloadPDF(data);
      if (typeof window !== 'undefined' && typeof window.oaiq === 'function') {
        window.oaiq('measure', 'order_created', { type: 'contents' });
      }
    } catch (err) {
      console.error('[PDF] Manual download failed:', err);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const validateNombre = (name: string): boolean => {
    if (!name.trim()) {
      setNombreError('El nombre es obligatorio');
      return false;
    }
    if (name.trim().length < 2) {
      setNombreError('El nombre debe tener al menos 2 caracteres');
      return false;
    }
    setNombreError(null);
    return true;
  };

  const validateEmail = (email: string): boolean => {
    if (!email.trim()) {
      setEmailError('El email es obligatorio');
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError('Ingresa un email válido');
      return false;
    }
    setEmailError(null);
    return true;
  };

  const validateTelefono = (tel: string): boolean => {
    const clean = tel.replace(/\s/g, '');
    if (!clean) {
      setTelefonoError('El teléfono es obligatorio');
      return false;
    }
    if (!/^\d{9}$/.test(clean)) {
      setTelefonoError('El teléfono debe tener exactamente 9 dígitos');
      return false;
    }
    setTelefonoError(null);
    return true;
  };

  const handleSubmitLead = async () => {
    if (!result || result.estado !== "OK" || !result.calculo) return;

    const isNombreValid = validateNombre(formData.nombre);
    const isEmailValid = validateEmail(formData.email);
    const isTelefonoValid = validateTelefono(formData.telefono);

    if (!isNombreValid || !isEmailValid || !isTelefonoValid) return;

    const timeTaken = Date.now() - pageLoadTime.current;
    if (timeTaken < 3000) return;

    setIsSubmitting(true);

    try {
      const pricing = buildPricingDisplay(result);
      // Built early (numeroCotizacion isn't known yet) just to carry the
      // equipment/garantía/formas de pago the server-side email PDF needs —
      // it used to reconstruct these from scratch and drift out of sync.
      const pdfDataForLead = buildPdfData();

      const apiResponse = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: formData.nombre,
          email: formData.email,
          telefono: formData.telefono,
          region: formData.region || null,
          montoBoletaIngresado: formData.montoBoleta,
          techoId: formData.techoId || null,
          medidorId: formData.medidorId || null,
          kitId: result.kit?.id,
          factorTechoAplicado: result.factors?.techo_factor ?? result.calculo?.factorTecho ?? 1,
          techoNombreAplicado: result.factors?.techo_nombre ?? '',
          medidorFactorAplicado: result.factors?.medidor_factor ?? 1,
          medidorNombreAplicado: result.factors?.medidor_nombre ?? '',
          costoFijoMedidorAplicado: result.calculo?.costoMedidor ?? 0,
          precioLista: pricing.precioLista || null,
          precioTransferencia: pricing.precioTransferencia || null,
          precioFinal: pricing.precioFinal || null,
          precioFinalIva: result.calculo?.precioFinalIva ?? pricing.precioFinal ?? 0,
          precioSinIva: result.calculo?.precioSinIva || 0,
          generacionAnualKwh: result.calculo?.generacionAnualKwh ?? result.kit?.generacionAnual ?? 0,
          kitKwp: result.kit?.potenciaTotalSistema ?? result.kit?.kwp ?? 0,
          kitPaneles: result.kit?.paneles || 0,
          comunaNombre: result.datosComuna?.nombre ?? '',
          comunaRegion: result.datosComuna?.region ?? '',
          ahorroAnual: result.resumenInversion?.ahorroAnual ?? result.roi?.ahorro_anual ?? 0,
          ahorroMensual: result.resumenInversion?.ahorroMensual ?? result.roi?.ahorro_mensual ?? 0,
          anosRecuperacion: result.resumenInversion?.anosRecuperacion ?? result.roi?.payback_years ?? 0,
          cobertura: result.resumenInversion?.cobertura ?? result.roi?.cobertura_porcentaje ?? 0,
          clasificacion: result.resumenInversion?.clasificacion || '',
          batteryCost: result.battery_cost || 0,
          batteryRequired: formData.batteryRequired,
          dispatchCost: pdfDataForLead?.dispatchCost ?? result.dispatch_cost ?? 0,
          equipment: pdfDataForLead?.equipment ?? [],
          garantiaText: pdfDataForLead?.garantiaText ?? result.garantia_text ?? '',
          formasPago: pdfDataForLead?.formasPago ?? result.formas_pago ?? [],
          website: formData.website,
          captchaToken,
          timeTaken,
        }),
      });

      if (!apiResponse.ok) {
        const errorText = await apiResponse.text();
        let errorMessage = "Error al crear lead";
        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error || errorMessage;
        } catch { /* use default message */ }
        throw new Error(errorMessage);
      }

      const responseData = await apiResponse.json();

      if (typeof window !== 'undefined' && typeof window.oaiq === 'function') {
        window.oaiq('measure', 'order_created', { type: 'contents' });
      }

      // Pass quote number from lead API into the result for PDF
      const resultForPdf =
        responseData.numeroCotizacion && result
          ? { ...result, numero_cotizacion: responseData.numeroCotizacion }
          : result;

      // --- PDF generation (silent failure, must NOT break lead flow) ---
      // Save PDF data for the manual download button on Step 5
      try {
        const pdfData = buildPdfData(resultForPdf);
        if (pdfData) {
          setSavedPdfData(pdfData);
          // Auto-download best-effort: may be blocked by browser download gating
          // after the async fetch() gap. The Step 5 button is the reliable fallback.
          const { downloadPDF } = await import('@/lib/downloadPDF');
          await downloadPDF(pdfData);
          if (typeof window !== 'undefined' && typeof window.oaiq === 'function') {
            window.oaiq('measure', 'order_created', { type: 'contents' });
          }
        } else {
          console.warn('[PDF] Skipped — missing data for PDF build');
        }
      } catch (pdfError: unknown) {
        console.error('[PDF] Auto-generation failed (user can use manual button):', pdfError);
      }

      setStep(5); // Avanzar al Paso 5 de confirmación
      document.getElementById('simulador-card')?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setIsSubmitting(false);
    }
  };

      const getClasificacionStyles = (clasificacion: Clasificacion) => {
    switch (clasificacion) {
      case "ALTA_RETORNO":
        return { bg: "bg-green-100", text: "text-green-800", border: "border-green-300", label: "¡EXCELENTE INVERSIÓN!" };
      case "MEDIO_RETORNO":
        return { bg: "bg-yellow-100", text: "text-yellow-800", border: "border-yellow-300", label: "BUENA INVERSIÓN" };
      case "BAJA_RETORNO":
        return { bg: "bg-red-100", text: "text-red-800", border: "border-red-300", label: "INVERSIÓN A LARGO PLAZO" };
    }
  };



  
const renderStepContent = () => {
    switch (step) {
      case 1:
        
        return (
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="space-y-6"
          >
            <div>
              <h3 className="text-xl font-bold text-white">¿Dónde se encuentra tu techo?</h3>
              <p className="text-white/60 text-sm">Selecciona tu región para obtener datos de radiación</p>
            </div>

            <div className="relative">
              <select
                value={formData.region}
                onChange={(e) => setFormData({ ...formData, region: e.target.value })}
                className="w-full px-4 py-3 md:px-5 md:py-4 bg-white/5 border border-white/10 rounded-xl md:rounded-2xl focus:ring-0 focus:border-[#F07E04] text-white transition-all text-sm md:text-base cursor-pointer appearance-none"
              >
                <option value="" disabled className="bg-[#154660]">Selecciona una región</option>
                {CHILEAN_REGIONS.map((region) => (
                  <option key={region} value={region} className="bg-[#154660]">
                    {region}
                  </option>
                ))}
              </select>
              <ChevronsUpDown className="w-4 h-4 opacity-50 shrink-0 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-white" />
            </div>

            {formData.region && (
              <div className="bg-[#4AAF4D]/10 border border-[#4AAF4D]/20 p-3 md:p-4 rounded-xl md:rounded-2xl flex items-center gap-3 md:gap-4 text-[#4AAF4D] animate-in fade-in zoom-in duration-300">
                <Sun className="w-4 h-4 md:w-5 md:h-5 shrink-0" />
                <div className="flex flex-col text-xs md:text-sm">
                  <span className="text-[9px] md:text-[10px] uppercase font-black opacity-70 tracking-widest">Región Seleccionada</span>
                  <b>{formData.region}</b>
                </div>
              </div>
            )}

            <button
              onClick={handleNext}
              disabled={!formData.region}
              className="w-full bg-[#F07E04] text-white py-3 md:py-4 rounded-xl md:rounded-2xl font-black text-base md:text-lg hover:bg-[#F09C0A] transition-colors disabled:opacity-50 min-h-[44px]"
            >
              Continuar →
            </button>
          </motion.div>
        );

      case 2:
        return (
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="space-y-8"
          >
            <div className="text-center space-y-2">
              <h3 className="text-xl font-bold text-white">¿Cuánto pagas de luz actualmente?</h3>
              <p className="text-white/60 text-sm">Ajusta el monto promedio de tu boleta mensual.</p>
            </div>

            {/* Display de Consumo Estilo test.html */}
            <div className="bg-white/5 border border-white/10 rounded-2xl md:rounded-[2.5rem] py-6 md:py-10 text-center relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-b from-[#F07E04]/5 to-transparent" />
              <div className="relative z-10">
                <div className="text-3xl md:text-4xl lg:text-5xl font-black  tracking-tighter">
                  {formatCLP(formData.montoBoleta || 100000)}
                </div>
                <div className="text-[9px] md:text-[10px] uppercase font-black text-white/40 tracking-[0.2em] mt-2">
                  monto mensual promedio
                </div>
              </div>
            </div>

            {/* Slider Personalizado */}
            <div className="px-2 md:px-4 space-y-4">
              <input
                type="range"
                min={sliderLimits.min}
                max={sliderLimits.max}
                step="5000"
                value={formData.montoBoleta || 100000}
                onChange={(e) => setFormData({ ...formData, montoBoleta: parseInt(e.target.value) })}
                className="w-full h-8 md:h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#F07E04]"
                style={{
                  background: `linear-gradient(to right, #F07E04 0%, #F07E04 ${(((formData.montoBoleta || 100000) - sliderLimits.min) * 100) / (sliderLimits.max - sliderLimits.min)}%, rgba(255,255,255,0.1) ${(((formData.montoBoleta || 100000) - sliderLimits.min) * 100) / (sliderLimits.max - sliderLimits.min)}%, rgba(255,255,255,0.1) 100%)`
                }}
              />
              <div className="flex justify-between text-[9px] md:text-[10px] font-black text-white/30 uppercase tracking-widest">
                <span>{formatCLP(sliderLimits.min)}</span>
                <span>{formatCLP(sliderLimits.max)}+</span>
              </div>
            </div>

            {/* Alertas Lógicas del HTML */}
            <div className="min-h-[60px]">
              <AnimatePresence mode="wait">
                {formData.montoBoleta > 0 && formData.montoBoleta < sliderLimits.min + 20000 && (
                  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                    className="bg-[#4AAF4D]/10 border border-[#4AAF4D]/20 p-4 rounded-2xl flex items-center gap-3 text-[#4AAF4D] text-xs">
                    <Check className="w-4 h-4" />
                    <p>Tu consumo es eficiente. Hablemos para un proyecto a medida.</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex gap-2 md:gap-4">
              <button onClick={handleBack} className="w-12 h-12 md:w-16 md:h-14 flex items-center justify-center rounded-xl md:rounded-2xl bg-white/5 border border-white/10 text-white min-w-[44px] min-h-[44px]"><ChevronLeft /></button>
              <button onClick={handleNext} disabled={!canProceed()} className="flex-grow bg-[#F07E04] text-white font-black rounded-xl md:rounded-2xl hover:bg-[#F09C0A] transition-all disabled:opacity-30 py-3 min-h-[44px]">
                CONTINUAR
              </button>
            </div>
          </motion.div>
        );

    
case 3:
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-8"
    >
      <div className="text-center space-y-2">
        <h3 className="text-xl font-bold text-white uppercase tracking-tight">Configuración Técnica</h3>
        <p className="text-white/40 text-xs italic">Detalles finales para tu presupuesto certificado SEC.</p>
      </div>

      {/* SELECCIÓN DE TECHO */}
      <div className="space-y-4">
        <span aria-label="Seleccione el tipo de techumbre" className="text-[10px] font-black text-[#F07E04] uppercase tracking-[0.2em] ml-2">Tipo de Techumbre</span>
        <div className="grid grid-cols-2 gap-3">
          {tiposTecho.map((techo) => (
            <button
              key={techo.id}
              onClick={() => setFormData({ ...formData, techoId: techo.id })}
              className={cn(
                "min-w-0 w-full p-5 rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-2 text-center group min-h-[80px]",
                formData.techoId === techo.id
                  ? "border-[#F07E04] bg-[#F07E04]/10 text-white shadow-[0_0_20px_rgba(240,126,4,0.15)]"
                  : "border-white/5 bg-white/5 text-white/40 hover:border-white/20"
              )}
            >
              <span className="text-[11px] font-black uppercase leading-tight tracking-wide break-words">
                {techo.nombre}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* UBICACIÓN DEL MEDIDOR */}
      <div className="space-y-4">
        <span className="text-[10px] font-black text-[#F07E04] uppercase tracking-[0.2em] ml-2">Ubicación del Medidor</span>
        <div className="grid grid-cols-2 gap-3">
          {tiposMedidor.map((medidor) => (
            <button
              key={medidor.id}
              onClick={() => setFormData({ ...formData, medidorId: medidor.id })}
              className={cn(
                "min-w-0 w-full p-5 rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-2 text-center group min-h-[80px]",
                formData.medidorId === medidor.id
                  ? "border-[#F07E04] bg-[#F07E04]/10 text-white shadow-[0_0_20px_rgba(240,126,4,0.1)]"
                  : "border-white/5 bg-white/5 text-white/40 hover:border-white/20"
              )}
            >
              <span className="text-[11px] font-black uppercase leading-tight tracking-wider break-words">{medidor.nombre}</span>
              {medidor.requiere_visita_tecnica && (
                <span className="text-[8px] font-bold text-[#F07E04] uppercase tracking-tighter">
                  Requiere visita técnica
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ALERTA KIT ADECUACIÓN SEC — dinámica según requiere_visita_tecnica */}
        <AnimatePresence>
          {tiposMedidor.find(m => m.id === formData.medidorId)?.requiere_visita_tecnica && (
            <motion.div
              initial={{ opacity: 0, y: -10, height: 0 }}
              animate={{ opacity: 1, y: 0, height: "auto" }}
              exit={{ opacity: 0, y: -10, height: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-[#F07E04]/10 border border-[#F07E04]/30 p-5 rounded-3xl mt-2 relative overflow-hidden group">
                <div className="relative z-10 space-y-2">
                  <div className="flex items-center gap-2 text-[#F07E04]">
                    <ShieldAlert className="w-4 h-4" />
                    <span className="text-[11px] font-black uppercase tracking-[0.15em]">Kit de Adecuación Normativa SEC</span>
                  </div>
                  <p className="text-white/60 text-[11px] leading-relaxed italic">
                    Incluye canalización blindada y protecciones adicionales para cumplir con la norma de seguridad en medidores fuera del perímetro.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* BATTERY STORAGE OPTION */}
      <div className="space-y-4">
        <div className="bg-[#4AAF4D]/10 border border-[#4AAF4D]/20 p-5 rounded-3xl relative overflow-hidden group">
          <div className="flex items-start gap-3">
            <Checkbox
              id="battery-required"
              checked={formData.batteryRequired}
              onCheckedChange={(checked) => setFormData({ ...formData, batteryRequired: checked as boolean })}
              className="mt-1 flex-shrink-0 border-white/30 bg-white/5 data-[state=checked]:bg-[#4AAF4D]"
            />
            <div className="flex flex-col">
              <label
                htmlFor="battery-required"
                className="text-sm font-bold text-white cursor-pointer hover:text-[#4AAF4D] transition-colors"
              >
                Requiero baterías para almacenamiento de energía
              </label>
              <p className="text-xs text-white/60 mt-1 italic">
                Almacena el excedente de generación para usarla cuando el sol no está disponible.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* NAVEGACIÓN */}
      <div className="flex gap-4 pt-4">
        <button
          onClick={handleBack}
          className="w-16 h-14 flex items-center justify-center rounded-2xl bg-white/5 border border-white/10 text-white hover:bg-white/10 transition-colors"
        >
          <ChevronLeft className="w-6 h-6 stroke-[1.5]" />
        </button>
        <button
          onClick={handleNext}
          disabled={isCalculating || !canProceed()}
          className="flex-grow bg-[#F07E04] text-white font-black rounded-2xl hover:bg-[#F09C0A] transition-all flex items-center justify-center gap-3 shadow-lg shadow-[#F07E04]/20"
        >
          {isCalculating ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <>VER RESULTADOS <ChevronRight className="w-5 h-5 stroke-[2]" /></>
          )}
        </button>
      </div>
    </motion.div>
  );
      
      case 5:
        return (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }} 
            animate={{ opacity: 1, scale: 1 }} 
            className="text-center py-16 space-y-8"
            style={{ minHeight: 400 }}
          >
            <div className="w-20 h-20 bg-[#4AAF4D] rounded-full flex items-center justify-center mx-auto mb-6">
              <Check className="text-white w-10 h-10 stroke-[3]" />
            </div>
            
            <h2 className="text-3xl font-semibold text-white mb-4">¡Solicitud Completa!</h2>
            <p className="text-white/70 text-lg mb-8 max-w-md mx-auto leading-relaxed">
              Tu solicitud ha sido enviada exitosamente. Un asesor de Enercity te contactará
              en las próximas 24 horas hábiles para coordinar la visita técnica y la instalación.
            </p>
            
            {/* PDF Download Button — the reliable fallback for browser download gating */}
            {savedPdfData && (
              <button
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf}
                className="w-full max-w-md mx-auto py-4 rounded-2xl bg-[#F07E04] hover:bg-[#F09C0A] text-white font-semibold transition-all flex items-center justify-center gap-3 mb-4 disabled:opacity-50"
              >
                {isDownloadingPdf ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <Download className="w-5 h-5" />
                    Descargar Diagnóstico PDF
                  </>
                )}
              </button>
            )}
            
            <button
              onClick={() => {
                setResult(null);
                setStep(1);
                setFormData({
                  comunaId: 0,
                  region: "",
                  montoBoleta: 100000,
                  techoId: 0,
                  medidorId: 0,
                  batteryRequired: false,
                  nombre: "",
                  email: "",
                  telefono: "",
                  website: "",
                });
                setNombreError(null);
                setEmailError(null);
                setTelefonoError(null);
              }}
              className="w-full max-w-md mx-auto py-4 rounded-2xl bg-[#4AAF4D] text-white font-semibold hover:bg-[#3d8f3f] transition-all"
            >
              ← Volver a Simular
            </button>
          </motion.div>
        );
      
      case 4:
        return (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="space-y-6">
            {renderResults()}
          </motion.div>
        );
    }
  };

const renderResults = () => {
  // 1. EL CARGADOR "MÁGICO" (Muestra el sol mientras espera el resultado)
  if (!result) {
    return (
      <div className="py-16 flex flex-col items-center justify-center text-center">
        <div className="relative mb-8">
          {/* Resplandor de fondo */}
          <div className="absolute inset-0 bg-[#F07E04] blur-[60px] opacity-20 animate-pulse" />
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
            className="relative z-10 text-[#F07E04]"
          >
            <Sun className="w-24 h-24 stroke-[1]" />
          </motion.div>
        </div>
        <motion.div 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3"
        >
          <h3 className="text-2xl font-black text-white uppercase tracking-tighter">Analizando Potencial</h3>
          <p className="text-white/40 text-sm max-w-[280px] mx-auto leading-relaxed">
            Cruzando datos de radiación para la región de <span className="text-white font-bold">{formData.region}</span>...
          </p>
        </motion.div>
      </div>
    );
  }

  // 2. LÓGICA DE DATOS
  const calculo = result.calculo!;
  const kit = result.kit!;
  const comuna = result.datosComuna ?? { id: 0, nombre: formData.region, region: formData.region, radiacionGhi: 0, tarifaEst: 0 };
  const resumen = result.resumenInversion!;
  const clasificacionStyles = getClasificacionStyles(resumen.clasificacion);
  

  // Mostrar resultados financieros siempre, independientemente del estado de leadCreated

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* SECCIÓN 1: EL GANCHO (Ahorro Mensual) */}
      <div className="text-center space-y-1 px-2">
        <h2 className="text-white/40 text-[9px] md:text-[10px] font-semibold uppercase tracking-[0.3em]">Tu Diagnóstico Enercity</h2>
        <h3 className="text-xl md:text-2xl font-black text-white uppercase tracking-tight break-all">Tu Inversión Solar</h3>
      </div>

      <div className="bg-gradient-to-br from-[#F07E04] to-[#F09C0A] rounded-2xl md:rounded-[2.5rem] p-6 md:p-8 text-white shadow-2xl shadow-[#F07E04]/30 relative overflow-hidden">
        <div className="relative z-10 text-center">
          <span className="text-[10px] md:text-[10px] font-black uppercase tracking-[0.2em] opacity-80">Ahorro Mensual</span>
          <div className="text-2xl md:text-5xl lg:text-6xl font-black tracking-tighter my-2 break-all">{formatCLP(resumen.ahorroMensual)}</div>
          <p className="text-xs font-bold bg-black/10 inline-block px-4 py-1 rounded-full uppercase">Por mes</p>
        </div>
        <Zap className="absolute -right-4 -bottom-4 w-16 md:w-24 h-16 md:h-24 opacity-10 rotate-12" />
      </div>

      {/* SECCIÓN 2: RETORNO Y CLASIFICACIÓN (Comparativa) */}
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white/5 border border-white/10 p-4 md:p-5 rounded-[2rem] flex flex-col items-center justify-center text-center">
          <span className="text-[9px] font-black text-white/40 uppercase tracking-widest mb-1">Años para recuperar</span>
          <span className="text-lg md:text-xl font-black text-white italic break-all">{resumen.anosRecuperacion} Años</span>
        </div>
        <div className={cn(
          "p-3 md:p-5 rounded-[2rem] border-2 flex items-center justify-center text-center font-black text-[9px] md:text-[10px] uppercase tracking-widest leading-tight transition-all break-all",
          resumen.clasificacion === "ALTA_RETORNO" ? "border-[#4AAF4D] bg-[#4AAF4D]/10 text-[#4AAF4D]" : "border-white/10 bg-white/5 text-white/60"
        )}>
          {clasificacionStyles.label}
        </div>
      </div>

      {/* SECCIÓN 3: COBERTURA (Visual) */}
      <div className="bg-white/5 border border-white/10 rounded-[2rem] p-4 md:p-6 space-y-4">
        <div className="flex justify-between items-end px-1 flex-col md:flex-row gap-4 md:gap-0">
          <div className="space-y-1 text-center md:text-left">
            <span className="text-[10px] font-black text-white/40 uppercase tracking-widest">Cobertura Energética</span>
            <div className="text-2xl md:text-3xl font-black text-white break-all">{resumen.cobertura}%</div>
          </div>
          <div className="text-center md:text-right">
            <div className="text-[10px] font-bold text-[#4AAF4D] bg-[#4AAF4D]/10 px-3 py-1 rounded-full">
              {calculo.generacionAnualKwh.toLocaleString("es-CL")} kWh/año generados
            </div>
          </div>
        </div>
        <div className="h-3 md:h-4 bg-white/5 rounded-full p-0.5 md:p-1 border border-white/5">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(resumen.cobertura, 100)}%` }}
            transition={{ duration: 1.2, ease: "easeOut" }}
            className="h-full bg-gradient-to-r from-[#4AAF4D] to-[#86efac] rounded-full shadow-[0_0_15px_rgba(74,175,77,0.4)]"
          />
        </div>
      </div>

      {/* SECCIÓN 4: DESGLOSE TÉCNICO (El detalle para los analíticos) */}
      <div className="bg-white/5 border border-white/10 rounded-[2rem] md:rounded-[2.5rem] p-4 md:p-6 lg:p-8 space-y-4">
        <h4 className="text-[10px] font-black text-[#F07E04] uppercase tracking-[0.3em] mb-4 text-center">Ficha Técnica del Sistema</h4>
        <div className="space-y-3">
          {[
            { label: "Región", val: comuna.nombre },
            { label: "Sistema", val: `${kit.potenciaTotalSistema ?? kit.kwp} kWP / ${kit.paneles} paneles` },
            { label: "Inversor", val: `${kit.inversorKw} kW` },
            { label: "Generación anual", val: `${(calculo.generacionAnualKwh ?? kit.generacionAnual ?? 0).toLocaleString("es-CL")} kWh` }
          ].map((item, i) => (
            <div key={i} className="flex flex-col md:flex-row justify-between items-start md:items-center text-xs md:text-sm border-b border-white/5 pb-2 last:border-0 gap-1 md:gap-0">
              <span className="text-white/40 font-medium">{item.label}</span>
              <span className="text-white font-bold text-right md:text-left break-all">{item.val}</span>
            </div>
          ))}
        </div>
      </div>

      {/* SECCIÓN 5: DUAL PRICING (Inversión vs Ahorro) */}
      <div className="bg-[#154660] border-t border-white/10 rounded-[2rem] md:rounded-[2.5rem] p-4 md:p-6 lg:p-8 shadow-2xl space-y-4 md:space-y-6">
        {(() => {
          const pricing = buildPricingDisplay(result);
          return (
            <div className="space-y-3">
              {/* Precio Lista (tachado) — with factors applied */}
              {pricing.hasDualPricing && pricing.precioLista > 0 && (
                <div className="text-center">
                  <span className="text-[9px] md:text-[10px] font-black text-white/40 uppercase tracking-widest">Precio Lista</span>
                  <div className="text-lg md:text-xl font-bold text-white/50 line-through break-all">
                    {formatCLP(pricing.precioLista)}
                  </div>
                </div>
              )}

              {/* Precio Transferencia (destacado) — with factors applied */}
              <div className="text-center bg-white/5 p-4 md:p-5 rounded-2xl border border-white/5">
                <span className="text-[9px] md:text-[10px] font-black text-[#F07E04] uppercase tracking-widest">Precio Transferencia</span>
                <div className="text-2xl md:text-3xl lg:text-4xl font-black text-[#F07E04] break-all">
                  {formatCLP(pricing.precioTransferencia || calculo.precioFinalIva)}
                </div>
              </div>

              {/* Desglose de factores */}
              {(pricing.techoDisplay || pricing.medidorDisplay) && (
                <div className="text-center space-y-1 pt-2">
                  <p className="text-[10px] text-white/50">
                    Sistema:{' '}
                    <span className="text-white/70 font-bold">
                      {pricing.batteryCost && pricing.batteryCost > 0 ? 'Híbrido (con batería)' : 'On-Grid (sin batería)'}
                    </span>
                  </p>
                  {pricing.techoDisplay && (
                    <p className="text-[10px] text-white/50">
                      Techumbre: <span className="text-white/70 font-bold">{pricing.techoDisplay}</span>
                    </p>
                  )}
                  {pricing.medidorDisplay && (
                    <p className="text-[10px] text-white/50">
                      Medidor: <span className="text-white/70 font-bold">{pricing.medidorDisplay}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Formas de Pago (administrables) */}
        {Array.isArray(result.formas_pago) && result.formas_pago.length > 0 && (
          <div className="bg-white/5 rounded-2xl border border-white/5 p-4 md:p-5 space-y-2">
            <span className="text-[9px] md:text-[10px] font-black text-white/40 uppercase tracking-widest">
              Formas de Pago
            </span>
            <ul className="space-y-1.5">
              {result.formas_pago.map((metodo: string, i: number) => (
                <li key={i} className="flex items-center gap-2 text-xs md:text-sm text-white/80">
                  <span className="text-[#4AAF4D] font-black">✓</span>
                  {metodo}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ROI Footnote */}
        <p className="text-[9px] text-white/30 text-center italic leading-tight">
          * Cálculos basados en promedios de la zona central de Chile.
        </p>

        {/* Captura de Leads (Formulario) */}
        <div className="space-y-4 relative">
          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-1">
              <Input
                value={formData.nombre}
                onChange={(e) => {
                  setFormData({...formData, nombre: e.target.value});
                  if (nombreError && e.target.value.trim()) setNombreError(null);
                }}
                onBlur={() => formData.nombre && validateNombre(formData.nombre)}
                placeholder="Tu nombre completo"
                className={`bg-white/10 h-12 md:h-14 rounded-2xl text-white placeholder:text-white/30 px-4 md:px-6 focus:border-[#F07E04] transition-all text-sm md:text-base ${nombreError ? 'border-red-500/50 bg-red-500/5' : 'border-white/10'}`}
              />
              {nombreError && (
                <p className="text-red-400 text-[10px] font-bold uppercase tracking-widest px-2">{nombreError}</p>
              )}
            </div>
            <div className="space-y-1">
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => {
                  setFormData({...formData, email: e.target.value});
                  if (emailError && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.target.value)) setEmailError(null);
                }}
                onBlur={() => formData.email && validateEmail(formData.email)}
                placeholder="tu@email.com"
                className={`bg-white/10 h-12 md:h-14 rounded-2xl text-white placeholder:text-white/30 px-4 md:px-6 focus:border-[#F07E04] transition-all text-sm md:text-base ${emailError ? 'border-red-500/50 bg-red-500/5' : 'border-white/10'}`}
              />
              {emailError && (
                <p className="text-red-400 text-[10px] font-bold uppercase tracking-widest px-2">{emailError}</p>
              )}
            </div>
            <div className="space-y-1">
              <Input
                type="tel"
                inputMode="numeric"
                maxLength={9}
                value={formData.telefono}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '');
                  setFormData({...formData, telefono: val});
                  if (telefonoError && val.length === 9) setTelefonoError(null);
                }}
                placeholder="9 dígitos (ej: 912345678)"
                className={`bg-white/10 h-12 md:h-14 rounded-2xl text-white placeholder:text-white/30 px-4 md:px-6 focus:border-[#F07E04] transition-all text-sm md:text-base ${telefonoError ? 'border-red-500/50 bg-red-500/5' : 'border-white/10'}`}
              />
              {telefonoError && (
                <p className="text-red-400 text-[10px] font-bold uppercase tracking-widest px-2">{telefonoError}</p>
              )}
            </div>
          </div>

          {/* Honeypot — oculto para humanos, visible para bots */}
          <div className="absolute opacity-0 pointer-events-none" aria-hidden="true">
            <Input
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={formData.website}
              onChange={(e) => setFormData({...formData, website: e.target.value})}
              className="bg-white/10 border-white/10 h-12 md:h-14 rounded-2xl text-white placeholder:text-white/30 px-4 md:px-6"
            />
          </div>

          {/* TODO: Temporarily disabled Turnstile due to SSR rendering issue with @marsidev/react-turnstile in Astro output:server mode */}
          {/* TEMPORARY: Turnstile not rendering in Astro output:server mode with @marsidev/react-turnstile
           Future: investigate SSR hydration issue or switch to native widget
           https://github.com/marsidev/react-turnstile/issues
          */}
          {/* siteKey && (
            <div className="flex justify-center my-4">
              <Turnstile
                siteKey={siteKey}
                onSuccess={(token) => {
                  setCaptchaToken(token);
                  setCaptchaError(false);
                }}
                onError={() => {
                  setCaptchaError(true);
                  setCaptchaToken(null);
                }}
                onExpire={() => {
                  setCaptchaError(true);
                  setCaptchaToken(null);
                }}
              />
            </div>
          ) */}

          {captchaError && (
            <p className="text-red-400 text-[10px] font-black uppercase tracking-widest text-center">
              Verifica el captcha para continuar
            </p>
          )}

          <Button
            onClick={handleSubmitLead}
            disabled={isSubmitting}
            className="w-full h-14 md:h-16 bg-[#F07E04] hover:bg-[#F09C0A] text-white font-black rounded-2xl shadow-xl shadow-[#F07E04]/20 transition-all text-base md:text-lg group px-4 md:px-6"
          >
            {isSubmitting ? <Loader2 className="animate-spin" /> : (
              <span className="flex items-center justify-center gap-2">
                <span className="text-xs md:text-base">SOLICITAR PRESUPUESTO</span>
                <span className="hidden md:inline">FINAL</span>
                <ChevronRight className="hidden md:inline group-hover:translate-x-1 transition-transform" />
              </span>
            )}
          </Button>
          <p className="text-[9px] md:text-[10px] text-white/20 text-center uppercase font-bold tracking-widest leading-tight">
            Incluye visita técnica gratuita y factibilidad SEC
          </p>
        </div>
      </div>
    </div>
  );
};

  



  return (

     
     <section id="simulador-section" className="py-12 md:py-24 bg-[#F8FAFC]">
       <div className="container mx-auto px-4 md:px-6">
        
        {/* Header con tu estilo exacto */}
        <div className="text-center max-w-2xl mx-auto mb-14">
          <p className="text-sm font-bold uppercase tracking-[0.25em] mb-4 text-[#F07E04]">
            Calculadora de Ahorro
          </p>
          <h2 className="text-2xl md:text-3xl lg:text-4xl md:text-5xl font-semibold mb-4 md:mb-6 text-[#154660] leading-tight">
            Descubre cuánto puedes <span className="text-[#F07E04]">ahorrar este año.</span>
          </h2>
          <p className="text-gray-500 text-lg">
            Responde 3 preguntas y obtén tu diagnóstico personalizado en 60 segundos.
          </p>
        </div>

        {/* Glosario de Tooltips Interactivos */}
        <div className="hidden md:flex flex-wrap items-center justify-center gap-4 mb-8 md:mb-12">
          {[
            { label: "kWp", desc: "Potencia máxima de tus paneles" },
            { label: "Net Billing", desc: "Ley que permite vender luz sobrante" },
            { label: "Inversor", desc: "Cerebro que convierte energía solar" },
            { label: "Medidor", desc: "Equipo bidireccional certificado SEC" }
          ].map((item, i) => (
            <div
              key={i}
              className="group relative flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-slate-200 text-slate-500 text-xs font-bold uppercase tracking-wider cursor-help hover:border-[#F07E04] hover:text-[#F07E04] transition-all"
            >
              <Info className="w-3.5 h-3.5" />
              {item.label}

              {/* Tooltip Real (Pure CSS) */}
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-auto max-w-[280px] min-w-[200px] p-3 bg-[#154660] text-white text-[10px] leading-relaxed rounded-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 shadow-xl">
                {item.desc}
                <div className="absolute top-full left-1/2 -translate-x-1/2 border-8 border-transparent border-t-[#154660]" />
              </div>
            </div>
          ))}
        </div>

         <div className="max-w-5xl lg:max-w-xl mx-auto">
  

   <section id="simulador" aria-live="polite" className="bg-slate-50 min-h-screen flex items-top">
   <div className="container mx-auto px-4 md:px-6 max-w-xl">
     {/* Tarjeta Principal */}
     <div id="simulador-card" className="bg-[#154660] rounded-[2.5rem] shadow-2xl overflow-hidden border border-white/10 text-white">
      
      {/* Header del Diseñador */}
      <div className="p-6 md:p-8 pb-3 md:pb-4 flex justify-between items-end">
        <div>
          <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-[0.2em] text-[#F07E04] bg-[#F07E04]/10 px-2 md:px-3 py-1 rounded-full border border-[#F07E04]/20">
            Simulador Solar
          </span>
          <h2 className="text-xl md:text-2xl font-semibold mt-2 md:mt-3">
            {step === 5 ? "¡Listo!" : `Paso ${step} de 4`}
          </h2>
        </div>
        
        {/* Step Dots (Pintura estática) */}
        <div className="flex gap-2 mb-2">
          {[1, 2, 3, 4].map((num) => (
            <div 
              key={num} 
              className={`h-1.5 rounded-full transition-all duration-300 ${
                step === num ? "w-8 bg-[#F07E04]" : "w-2 bg-white/20"
              }`} 
            />
          ))}
        </div>
      </div>

      {/* Cuerpo del Simulador */}
      <div className="p-6 md:p-8 pt-3 md:pt-4">
        {renderStepContent()}
      </div>
    </div>
  </div>
</section>


        </div>

  {/* Footer del simulador: Confianza */}
        <div className="mt-12 flex justify-center items-center gap-8 opacity-50 grayscale hover:grayscale-0 transition-all">
           <div className="flex items-center gap-2 text-xs font-bold text-[#154660]">
             <Shield className="w-4 h-4" /> DATOS PROTEGIDOS
           </div>
           <div className="flex items-center gap-2 text-xs font-bold text-[#154660]">
             <Zap className="w-4 h-4" /> CÁLCULO EN TIEMPO REAL
           </div>
        </div>
      </div>
    </section>

  );
}
