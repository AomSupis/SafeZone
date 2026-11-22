import RouteSimulator from '../../components/RouteSimulator';
export default function SimulatorPage() {
  return <main className="sim-page"><header><div><p className="eyebrow">SAFEZONE · INTERACTIVE PLAYGROUND</p><h1>Draw a walk. Watch the response.</h1><p>Explore safe-zone crossings with synthetic GPS readings.</p></div><a className="sim-back" href="/">← Tracking dashboard</a></header><RouteSimulator/></main>;
}
