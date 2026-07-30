export const BUSINESS_TYPES = [
  "MOTOR_CARRIER",
  "PRIVATE_FLEET",
  "TRUCK_REPAIR_COMPANY",
  "TRAILER_REPAIR_COMPANY",
  "REEFER_REPAIR_COMPANY",
  "MOBILE_ROADSIDE_REPAIR",
  "TOWING_AND_RECOVERY",
  "FLEET_MAINTENANCE_PROVIDER",
] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  MOTOR_CARRIER: "Motor Carrier",
  PRIVATE_FLEET: "Private Fleet",
  TRUCK_REPAIR_COMPANY: "Truck Repair Company",
  TRAILER_REPAIR_COMPANY: "Trailer Repair Company",
  REEFER_REPAIR_COMPANY: "Reefer Repair Company",
  MOBILE_ROADSIDE_REPAIR: "Mobile Roadside Repair",
  TOWING_AND_RECOVERY: "Towing and Recovery",
  FLEET_MAINTENANCE_PROVIDER: "Fleet Maintenance Provider",
};

export const MOTOR_CARRIER_BUSINESS_TYPES = [
  "MOTOR_CARRIER",
  "PRIVATE_FLEET",
] as const satisfies readonly BusinessType[];

export function isMotorCarrierBusiness(
  value: BusinessType,
): boolean {
  return (MOTOR_CARRIER_BUSINESS_TYPES as readonly BusinessType[]).includes(
    value,
  );
}
