const offerStatus = {
  PENDING: 'Awaiting student response',
  ACCEPTED: 'Offer accepted',
  DECLINED: 'Offer declined',
}

export default function OfferDetails({ offer }) {
  return <>
    <p><strong>{offerStatus[offer.status]}</strong></p>
    <p>Proposed start date <time dateTime={offer.startDate}>{offer.startDate}</time></p>
    <p className="application-letter">{offer.details}</p>
    {offer.respondedAt && <p>Response recorded {new Date(offer.respondedAt).toLocaleDateString('en-IN')}</p>}
  </>
}
