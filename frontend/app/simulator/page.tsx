import RouteSimulator from '../../components/RouteSimulator';
import BrandLogo from '../../components/brand/BrandLogo';
export default function SimulatorPage() {
  return <main className="sim-page"><header><div><BrandLogo className="brand-section"/><p className="eyebrow">INTERACTIVE PLAYGROUND</p><h1>Draw a walk. Watch the response.</h1><p>Explore safe-zone crossings with synthetic GPS readings.</p></div><a className="sim-back" href="/">← Caregiver app</a></header><RouteSimulator/></main>;
}
