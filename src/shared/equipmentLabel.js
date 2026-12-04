/**
 * How a machine is named to someone outside the company.
 *
 * A machine filed without a code of its own receives one made here from the site, a section and
 * part of its record's identifier ("NRD-ST1-456E51"). That code is this application's handle: a
 * client never wrote it and a technician cannot find it on a nameplate. Outside the company a
 * machine is named by what it is, with the client's own code when a register or the owner gave one.
 */
const made = (id) => String(id || "").replaceAll("-", "").slice(0, 6).toUpperCase();

/** Whether a machine's code was made by the application (it ends with the start of its record's id). */
export function generatedAssetCode(asset) {
  const code = String(asset?.asset_code ?? asset?.assetCode ?? "").toUpperCase(), tail = made(asset?.id);
  return !!code && !!tail && code.endsWith(`-${tail}`);
}

/** The machine as a client or a technician reads it. `detail` adds brand and model for the technician. */
export function outwardEquipment(asset, { detail = false } = {}) {
  if (!asset) return "";
  const code = generatedAssetCode(asset) ? "" : asset.asset_code ?? asset.assetCode;
  const parts = [code, asset.equipment_type ?? asset.equipmentType, ...(detail ? [asset.brand, asset.model_reference ?? asset.modelReference] : [])];
  return parts.map((p) => String(p || "").trim()).filter(Boolean).join(" · ");
}
