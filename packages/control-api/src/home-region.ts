type OrganisationHomeRegionArea =
  "wnam" | "enam" | "sam" | "weur" | "eeur" | "apac" | "oc" | "afr" | "me";

type OrganisationHomeRegion = Readonly<{
  id: string;
  area: OrganisationHomeRegionArea;
}>;

export type OrganisationHomeRegions = Readonly<{
  suggested: string;
  choices: readonly OrganisationHomeRegion[];
}>;
