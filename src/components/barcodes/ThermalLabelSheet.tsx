"use client";

import { useEffect, useState } from "react";
import bwipjs from "bwip-js/browser";
import QRCode from "qrcode";
import { Download, Printer, Tag } from "lucide-react";
import { formatNPR } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type { BarcodeRegistryRow, ProductRow } from "@/types/database";

export type LabelPreset = "THERMAL_50X25" | "CARTON_100X60" | "A4_GRID";

interface RenderedLabelGraphics {
  code128DataUrl: string;
  qrDataUrl: string;
}

interface ThermalLabelSheetProps {
  barcodes: BarcodeRegistryRow[];
  productById: Map<string, ProductRow>;
  retailPriceByProductId: Map<string, number>;
}

export function ThermalLabelSheet({
  barcodes,
  productById,
  retailPriceByProductId,
}: ThermalLabelSheetProps) {
  const [preset, setPreset] = useState<LabelPreset>("THERMAL_50X25");
  const [graphicsMap, setGraphicsMap] = useState<
    Record<string, RenderedLabelGraphics>
  >({});

  useEffect(() => {
    let cancelled = false;

    async function generateAll() {
      const nextMap: Record<string, RenderedLabelGraphics> = {};

      for (const item of barcodes) {
        let code128DataUrl = "";
        try {
          const canvas = document.createElement("canvas");
          bwipjs.toCanvas(canvas, {
            bcid: "code128",
            text: item.barcode_string,
            scale: 2,
            height: 10,
            includetext: false,
            backgroundcolor: "FFFFFF",
          });
          code128DataUrl = canvas.toDataURL("image/png");
        } catch {
          code128DataUrl = "";
        }

        let qrDataUrl = "";
        try {
          qrDataUrl = await QRCode.toDataURL(item.qr_signed_payload, {
            width: 360,
            margin: 2,
            errorCorrectionLevel: "M",
          });
        } catch {
          qrDataUrl = "";
        }

        nextMap[item.id] = { code128DataUrl, qrDataUrl };
      }

      if (!cancelled) {
        setGraphicsMap(nextMap);
      }
    }

    if (barcodes.length > 0) {
      void generateAll();
    } else {
      setGraphicsMap({});
    }

    return () => {
      cancelled = true;
    };
  }, [barcodes]);

  async function handleDownloadQrPng(item: BarcodeRegistryRow) {
    let url = graphicsMap[item.id]?.qrDataUrl ?? "";
    if (!url) {
      url = await QRCode.toDataURL(item.qr_signed_payload, {
        width: 360,
        margin: 2,
        errorCorrectionLevel: "M",
      });
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.barcode_string}.png`;
    a.click();
  }

  if (barcodes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
        <Tag className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-700">
          Print Queue Empty
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Select barcodes from the registry table (or mint a new batch) to
          render Code-128 &amp; Signed QR thermal labels.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Controls (Hidden on Print) */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Label Layout:
          </span>
          {(
            [
              ["THERMAL_50X25", "50×25mm Unit Thermal"],
              ["CARTON_100X60", "100×60mm Master Carton"],
              ["A4_GRID", "A4 3-Column Sheet"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPreset(id)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                preset === id
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
        >
          <Printer className="h-4 w-4" />
          Print {barcodes.length} Label{barcodes.length > 1 ? "s" : ""}
        </button>
      </div>

      {/* Printable Label Grid */}
      <div
        className={cn(
          "rounded-2xl border border-slate-200 bg-white p-4 print:border-none print:p-0",
          preset === "THERMAL_50X25" &&
            "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2",
          preset === "CARTON_100X60" &&
            "grid gap-4 md:grid-cols-2 print:grid-cols-1",
          preset === "A4_GRID" && "grid gap-3 sm:grid-cols-3 print:grid-cols-3"
        )}
      >
        {barcodes.map((item) => {
          const product = item.product_id
            ? productById.get(item.product_id)
            : undefined;
          const retailMrp = item.product_id
            ? retailPriceByProductId.get(item.product_id)
            : undefined;
          const gfx = graphicsMap[item.id];
          const isCarton = item.barcode_type === "MASTER_CARTON";

          if (preset === "CARTON_100X60" || isCarton) {
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 rounded-xl border-2 border-slate-900 bg-white p-4 break-inside-avoid"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      {isCarton ? "MASTER CARTON" : item.barcode_type}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-600">
                      PROV: {item.province_code} • BATCH: {item.batch_id}
                    </span>
                  </div>
                  <p className="truncate text-sm font-bold text-slate-900">
                    {product?.name ?? item.sku_code}
                  </p>
                  <p className="text-xs text-slate-600">
                    SKU:{" "}
                    <span className="font-mono font-semibold">
                      {item.sku_code}
                    </span>{" "}
                    • Qty:{" "}
                    <span className="font-bold">{item.initial_quantity}</span>{" "}
                    {product?.unit_of_measure ?? "UNITS"}
                  </p>

                  {gfx?.code128DataUrl && (
                    <img
                      src={gfx.code128DataUrl}
                      alt={item.barcode_string}
                      className="mt-1 h-10 w-full max-w-[260px] object-contain object-left"
                    />
                  )}
                  <p className="font-mono text-[11px] font-bold tracking-tight text-slate-900">
                    {item.barcode_string}
                  </p>
                </div>

                {gfx?.qrDataUrl && (
                  <div className="shrink-0 text-center">
                    <img
                      src={gfx.qrDataUrl}
                      alt={`QR ${item.barcode_string}`}
                      className="h-24 w-24 rounded border border-slate-200 p-1"
                    />
                    <p className="mt-1 font-mono text-[9px] font-semibold text-slate-500">
                      HMAC {item.hmac_checksum}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDownloadQrPng(item)}
                      className="no-print mt-1.5 inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Download className="h-3 w-3" />
                      QR PNG
                    </button>
                  </div>
                )}
              </div>
            );
          }

          return (
            <div
              key={item.id}
              className="flex flex-col justify-between rounded-lg border border-slate-300 bg-white p-3 break-inside-avoid"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold text-slate-900">
                    {product?.name ?? item.sku_code}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {item.barcode_type === "BATCH_LOT"
                      ? `LOT QTY: ${item.remaining_quantity}`
                      : `UNIT: ${item.unit_or_lot_id}`}{" "}
                    • {item.province_code}
                    {retailMrp !== undefined
                      ? ` • MRP ${formatNPR(retailMrp, { showDecimals: false })}`
                      : ""}
                  </p>
                </div>
                {gfx?.qrDataUrl && (
                  <img
                    src={gfx.qrDataUrl}
                    alt={`QR ${item.barcode_string}`}
                    className="h-12 w-12 shrink-0"
                  />
                )}
              </div>

              <div className="mt-2">
                {gfx?.code128DataUrl && (
                  <img
                    src={gfx.code128DataUrl}
                    alt={item.barcode_string}
                    className="h-9 w-full object-contain"
                  />
                )}
                <p className="mt-0.5 text-center font-mono text-[10px] font-bold tracking-tight text-slate-900">
                  {item.barcode_string}
                </p>
                <div className="no-print mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleDownloadQrPng(item)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3 w-3" />
                    Download QR PNG
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
