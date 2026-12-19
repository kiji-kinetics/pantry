/**
 * The carrier's own page of a parcel, by the code of the delivery service. A
 * service of another carrier has no link: the page shows the number only.
 */
const CARRIERS: readonly Readonly<{
  services: RegExp;
  url: (trackingNumber: string) => string;
}>[] = [
  {
    services: /^takkyubin/u,
    url: (number) =>
      `https://jizen.kuronekoyamato.co.jp/jizen/servlet/crjz.b.NQ0010?id=${number}`,
  },
  {
    services: /^(?:ems|international_parcel|yu_pack)/u,
    url: (number) =>
      `https://trackings.post.japanpost.jp/services/srv/search/direct?reqCodeNo1=${number}`,
  },
];

export function carrierTrackingUrl(
  serviceCode: string,
  trackingNumber: string,
): string | undefined {
  return CARRIERS.find(({ services }) => services.test(serviceCode))?.url(
    encodeURIComponent(trackingNumber),
  );
}
