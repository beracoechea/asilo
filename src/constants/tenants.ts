/** Alcance especial: concentrado de todas las residencias asignadas al usuario */
export const ALL_RESIDENCES_ID = '__all__';

export function isAllResidencesScope(tenantId: string | null | undefined): boolean {
  return tenantId === ALL_RESIDENCES_ID;
}
