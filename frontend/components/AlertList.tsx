'use client';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, errorMessage, isAbort, paths } from '../lib/api';

type Alert = {id:number;timestamp:string;message:string;acknowledged_at:string|null};

export default function AlertList({patient}: {patient:string}) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState<number|null>(null);
  // Ignore a poll started before an acknowledgement completed.
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const startedAt = revision.current;
      try {
        const items = await apiFetch<Alert[]>(paths.alerts(patient), {signal:controller.signal});
        if (active && startedAt === revision.current) {setAlerts(items);setLoaded(true);setError('');}
      } catch (e) {if (active && !isAbort(e)) setError(errorMessage(e, 'Alerts unavailable'));}
      finally {if (active) timer = setTimeout(refresh,2000);}
    }
    setAlerts([]);setLoaded(false);
    void refresh();
    return () => {active=false;controller.abort();clearTimeout(timer);};
  }, [patient]);

  async function acknowledge(id:number) {
    setPending(id);setActionError('');
    try {
      const updated = await apiFetch<Alert>(paths.acknowledge(patient, id), {method:'POST'});
      revision.current += 1;
      setAlerts(items => items.map(item => item.id === id ? updated : item));
    } catch (e) {setActionError(`Could not acknowledge alert. ${errorMessage(e, 'Please retry.')}`);}
    finally {setPending(null);}
  }

  return <section className="alerts" aria-labelledby="alerts-heading">
    <h3 id="alerts-heading">Caregiver alerts</h3>
    <p className="muted">Zone-exit events remain here after the patient returns. Acknowledging records review; it does not confirm safety.</p>
    {error && <p role="alert" className="warning">{error}. Displayed alerts may be out of date.</p>}
    {actionError && <p role="alert" className="warning">{actionError}</p>}
    {!loaded && !error && <p>Loading alerts…</p>}
    {loaded && !error && alerts.length === 0 && <p>No zone-exit alerts recorded.</p>}
    <ul className="alert-list">{alerts.map(alert => <li key={alert.id}>
      <strong>Safe-zone exit · {alert.acknowledged_at ? 'Acknowledged' : 'Needs review'}</strong>
      <p><time dateTime={alert.timestamp}>{new Date(alert.timestamp).toLocaleString()}</time></p>
      <p>{alert.message}</p>
      {alert.acknowledged_at ? <p className="muted">Acknowledged {new Date(alert.acknowledged_at).toLocaleString()}</p> :
        <button disabled={pending !== null} onClick={() => void acknowledge(alert.id)} aria-label={`Acknowledge alert ${alert.id}`}>
          {pending === alert.id ? 'Acknowledging…' : 'Acknowledge'}
        </button>}
    </li>)}</ul>
    {alerts.length === 100 && <p className="muted">Showing up to 100 alerts, pending reviews first. Use the API for more history.</p>}
  </section>;
}
