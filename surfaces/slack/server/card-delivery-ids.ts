type CardDeliveryIds = Readonly<{
  notice(subjectId: string): string;
  update(subjectId: string, shows?: string): string;
  isCard(deliveryId: string): boolean;
  noticeOfUpdate(deliveryId: string): string | null;
}>;

export function cardDeliveryIds(name: string): CardDeliveryIds {
  const notice = `${name}_notice_`;
  const update = `${name}_update_`;
  return {
    notice: (subjectId) => `${notice}${subjectId}`,
    update: (subjectId, shows) =>
      shows === undefined
        ? `${update}${subjectId}`
        : `${update}${subjectId}:${shows}`,
    isCard: (deliveryId) =>
      deliveryId.startsWith(notice) || deliveryId.startsWith(update),
    noticeOfUpdate: (deliveryId) =>
      deliveryId.startsWith(update)
        ? `${notice}${deliveryId.slice(update.length).split(":")[0]}`
        : null,
  };
}
