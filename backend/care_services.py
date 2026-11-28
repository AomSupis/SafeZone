"""Care services: future integrations shown on the Health tab, as provider stubs only.

GET  /patients/{patient_id}/care-services                       list the services and their state ('coming_soon')
POST /patients/{patient_id}/care-services/{service}/request     SAFEZONE_DEMO=1 only (404 otherwise): a demo answer

Two services are planned: hospital transport and check-up booking. Like health_portals.py, this is a demo surface,
not a vendor link. Each service sits behind the CareServiceProvider interface so a real provider can be dropped in
later; today every provider is a stub that books nothing, stores nothing and makes no network call.
"""
import re
from dataclasses import dataclass
from typing import Literal, Protocol

from fastapi import HTTPException

if __package__:
    from .clock import clock
else:
    from clock import clock

ServiceId = Literal['hospital_transport', 'checkup_booking']
State = Literal['coming_soon', 'available']


@dataclass(frozen=True)
class ServiceInfo:
    id: str
    name: str
    description: str
    state: State


class CareServiceProvider(Protocol):
    """What a real integration has to provide. `request` must not be called with real personal data in the demo."""
    def info(self) -> ServiceInfo: ...

    def request(self, patient_id: str) -> dict: ...


class StubProvider:
    """A provider that is not connected yet: it describes itself and answers every request with 'coming soon'."""
    def __init__(self, service_id: str, name: str, description: str):
        self._info = ServiceInfo(service_id, name, description, 'coming_soon')

    def info(self) -> ServiceInfo:
        return self._info

    def request(self, patient_id: str) -> dict:
        return {'service': self._info.id, 'patient_id': patient_id, 'status': 'coming_soon', 'demo': True,
                'sent': False, 'message': f'{self._info.name} is coming soon. Nothing was booked or sent.'}


PROVIDERS: dict[str, CareServiceProvider] = {
    'hospital_transport': StubProvider('hospital_transport', 'Hospital transport',
                                       'Book a ride to and from hospital appointments, with an escort if needed.'),
    'checkup_booking': StubProvider('checkup_booking', 'Check-up booking',
                                    'Book routine check-ups and follow-up appointments.'),
}
LABEL = 'Future integration. Coming soon; nothing is booked in this demo.'


def services_view(patient_id: str) -> dict:
    services = []
    for provider in PROVIDERS.values():
        i = provider.info()
        services.append({'id': i.id, 'name': i.name, 'description': i.description, 'state': i.state})
    return {'patient_id': patient_id, 'demo': True, 'label': LABEL, 'writable': clock.enabled, 'services': services}


def register_care_services(app):
    def check_patient(patient_id):
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', patient_id):
            raise HTTPException(status_code=422, detail='Invalid patient ID')

    @app.get('/patients/{patient_id}/care-services', tags=['Health'])
    def get_services(patient_id: str):
        check_patient(patient_id)
        return services_view(patient_id)

    @app.post('/patients/{patient_id}/care-services/{service}/request', tags=['Health'])
    def request_service(patient_id: str, service: str):
        if not clock.enabled:
            raise HTTPException(status_code=404, detail='Care services are a demo preview. Start the API with SAFEZONE_DEMO=1.')
        check_patient(patient_id)
        provider = PROVIDERS.get(service)
        if provider is None:
            raise HTTPException(status_code=404, detail='Unknown care service')
        return provider.request(patient_id)
