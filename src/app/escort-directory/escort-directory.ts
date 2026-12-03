import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, Inject, OnDestroy, OnInit, PLATFORM_ID } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, Subject, takeUntil, timeout } from 'rxjs';
import { PublicPageDataService } from '../service/public-page-data.service';
import { ApiServices } from '../api/api.service';
import { Cliente } from '../models/models.interface';
import { LocationSeoService } from '../service/location-seo.service';
import { SeoService } from '../service/seo.service';
import { SsrResponseService } from '../service/ssr-response.service';
import { Pagenotfound } from '../pagenotfound/pagenotfound';
import { Storieshome } from '../storieshome/storieshome';
import { MethodService } from '../method/method.service';
import { isPublicActiveProfile } from '../../sitemap';
import { rStoriesHome } from '../models/response.interface';

interface LocationItem {
  id: string | number;
  nombre: string;
  slug: string;
  id_ciudad?: string | number;
  region?: string;
  idComuna?: string | number;
  idMetro?: string | number;
  NombreMetro?: string;
}

type LocationType = 'city' | 'commune' | 'metro';

interface LocalContent {
  intro: string;
  heading: string;
  paragraphs: string[];
  faqs: Array<{ question: string; answer: string }>;
}


@Component({
  selector: 'app-escort-directory',
  imports: [CommonModule, RouterLink, Pagenotfound, Storieshome],
  templateUrl: './escort-directory.html',
  styleUrls: ['../home/home.css', './escort-directory.css']
})
export class EscortDirectory implements OnInit, OnDestroy {
  private readonly destroyed = new Subject<void>();
  private readonly locationChanges = new Subject<void>();
  readonly sUrlRps = 'https://paramoursfilesblobazure.blob.core.windows.net/rpsfilescontainer/';
  readonly proFileImg = `${this.sUrlRps}avatar_anunciante.png`;
  relatedLocations: Array<{ label: string; url: string }> = [];

  slug = '';
  locationName = '';
  locationContext = '';
  locationType: LocationType = 'city';
  locationId: string | number | null = null;
  private locationCityId: string | number | null = null;
  private locationCommuneId: string | number | null = null;
  profiles: Cliente[] = [];
  loading = true;
  loadError = false;
  notFound = false;
  content: LocalContent | null = null;

  constructor(
    private route: ActivatedRoute,
    private api: ApiServices,
    private seoService: LocationSeoService,
    private globalSeoService: SeoService,
    private ssrResponse: SsrResponseService,
    private methodService: MethodService,
    @Inject(PLATFORM_ID) private platformId: object,
    private publicData: PublicPageDataService
  ) { }

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntil(this.destroyed)).subscribe(params => {
      this.slug = params.get('slug') ?? '';
      this.loadLocation();
    });
  }

  ngOnDestroy(): void {
    this.destroyed.next();
    this.destroyed.complete();
    this.locationChanges.complete();
  }

  private loadLocation(): void {
    this.locationChanges.next();
    this.loading = true;
    this.loadError = false;
    this.notFound = false;
    this.profiles = [];
    this.methodService.tStoriesHome.emit([]);
    this.locationName = '';
    this.content = null;
    this.relatedLocations = [];
    this.locationContext = '';

    forkJoin({
      clients: this.publicData.catalog(),
      ciudades: this.api.getCiudades().pipe(timeout(6000)),
      comunas: this.api.getComunas().pipe(timeout(6000)),
      metros: this.api.getMetros().pipe(timeout(6000))
    }).pipe(map(data => {
      if (![data.ciudades, data.comunas, data.metros].every(Array.isArray)) throw new Error('Invalid location catalog');
      return data;
    }), takeUntil(this.locationChanges), takeUntil(this.destroyed)).subscribe({
      next: ({ clients, ciudades, comunas, metros }) => {
        const city = (ciudades as LocationItem[]).find(item => item.slug === this.slug);
        const commune = (comunas as LocationItem[]).find(item => item.slug === this.slug);
        const metro = this.slug === 'manquehue'
          ? (metros as LocationItem[]).find(item => item.NombreMetro?.toLowerCase() === 'manquehue')
          : undefined;
        const location = metro ?? commune ?? city;

        if (!location) {
          this.loading = false;
          this.notFound = true;
          this.ssrResponse.setNotFound();
          this.globalSeoService.applyStaticRouteSeo('/404');
          return;
        }

        this.locationType = metro ? 'metro' : commune ? 'commune' : 'city';
        this.locationId = metro ? metro.idMetro ?? null : location.id;
        const parentCommune = metro
          ? (comunas as LocationItem[]).find(item => item.id.toString() === metro.idComuna?.toString())
          : commune;
        this.locationCityId = parentCommune?.id_ciudad ?? null;
        this.locationCommuneId = parentCommune?.id ?? null;
        this.locationName = metro ? 'Manquehue, Las Condes' : location.nombre;
        const parentCity = (ciudades as LocationItem[]).find(item =>
          String(item.id) === String(this.locationCityId));
        // Only use catalog relationships; never infer that a city belongs to Santiago.
        this.locationContext = parentCity ? `comuna de ${parentCommune?.nombre}, ciudad de ${parentCity.nombre}` : '';
        if (this.locationType === 'commune') this.locationContext = parentCity ? `comuna de la ciudad de ${parentCity.nombre}` : 'comuna';
        if (this.locationType === 'city') this.locationContext = city?.region ?? '';

        if (!clients) {
          this.loadError = true;
          this.loading = false;
          this.ssrResponse.setUnavailable();
          this.globalSeoService.setUnavailableSeo();
          return;
        }

        const allProfiles = clients.filter(profile => isPublicActiveProfile({ ...profile }));
        this.profiles = allProfiles.filter(profile => this.matchesLocation(profile));
        this.content = this.buildDefaultContent(this.locationName, comunas as LocationItem[]);
        this.loadLocationStories();
        this.relatedLocations = this.buildRelatedLocations(comunas as LocationItem[], allProfiles);
        this.loading = false;
        this.updateSeo();
      },
      error: () => {
        this.loadError = true;
        this.loading = false;
        this.ssrResponse.setUnavailable();
        this.globalSeoService.setUnavailableSeo();
      }
    });
  }

  get directoryIntro(): string {
    return this.content?.intro ?? '';
  }

  get visibleRelatedLocations() {
    const currentUrl = `/escort-${this.slug}`;
    return this.relatedLocations.filter(location => location.url !== currentUrl);
  }

  getProfileUrl(profile: Cliente): string {
    return `/profile/${profile.iD_USUARIO}/${(profile as any).slug ?? ''}`;
  }

  trackProfile(_index: number, profile: Cliente): number {
    return profile.iD_USUARIO;
  }

  private buildRelatedLocations(communes: LocationItem[], profiles: Cliente[]): Array<{ label: string; url: string }> {
    const communeLinks = communes
      .filter(commune => commune.slug && commune.id_ciudad != null && profiles.some(profile =>
        profile.ciudad?.toString() === commune.id_ciudad?.toString() &&
        profile.comuna?.toString() === commune.id.toString()
      ))
      .map(commune => ({ label: commune.nombre, url: `/escort-${commune.slug}` }))
      .sort((left, right) => left.label.localeCompare(right.label, 'es'));

    return [{ label: 'Santiago', url: '/escort-santiago' }, ...communeLinks];
  }
  private matchesLocation(profile: Cliente): boolean {
    if (this.locationId === null) return false;
    // A commune/metro value may remain set on profiles outside Santiago.
    // Validate the complete location hierarchy before using those fields.
    if (this.locationType !== 'city') {
      if (this.locationCityId === null || profile.ciudad?.toString() !== this.locationCityId.toString()) return false;
      if (this.locationCommuneId === null || profile.comuna?.toString() !== this.locationCommuneId.toString()) return false;
    }
    const value = this.locationType === 'metro'
      ? profile.metro
      : this.locationType === 'commune' ? profile.comuna : profile.ciudad;
    return value?.toString() === this.locationId.toString();
  }

  private loadLocationStories(): void {
    if (!isPlatformBrowser(this.platformId) || this.profiles.length === 0) {
      this.methodService.tStoriesHome.emit([]);
      return;
    }

    const profileIds = new Set(this.profiles.map(profile => profile.iD_USUARIO.toString()));

    this.api.GetAllActiveStoriesUser().pipe(
      takeUntil(this.locationChanges), takeUntil(this.destroyed),
      timeout(6000),
      catchError(() => of({ oStories: [], message: '', ncoderror: '' } as rStoriesHome))
    ).subscribe(response => {
      const stories = Array.isArray(response.oStories) ? response.oStories : [];
      const locationStories = stories.filter(story =>
        profileIds.has(story.iD_USUARIO?.toString())
      );

      this.methodService.tStoriesHome.emit(locationStories);
    });
  }

  private updateSeo(): void {
    if (!this.locationName || !this.content) return;
    this.seoService.setLocationSeo({
      locationName: this.locationName,
      slug: this.slug,
      description: this.content.intro,
      locationContext: this.locationContext,
      profiles: this.profiles.map(profile => ({ name: profile.nombrE_USUARIO, url: this.getProfileUrl(profile) })),
      profileCount: this.profiles.length,
      faqs: this.content.faqs,
      locationType: this.locationType
    });
  }

  private buildDefaultContent(locationName: string, communes: LocationItem[]): LocalContent {
    const count = this.profiles.length;
    const context = this.locationContext ? ` (${this.locationContext})` : '';
    const names = this.profiles.map(profile => profile.nombrE_USUARIO).filter(Boolean);
    const paragraphs: string[] = [];
    if (names.length) paragraphs.push(`Perfiles publicados en ${locationName}: ${names.join(', ')}.`);
    if (this.locationType === 'city') {
      const sectors = communes.filter(commune => String(commune.id_ciudad) === String(this.locationId))
        .map(commune => ({ name: commune.nombre, count: this.profiles.filter(profile => String(profile.comuna) === String(commune.id)).length }))
        .filter(sector => sector.count > 0);
      if (sectors.length) paragraphs.push(`Distribución de los perfiles de ${locationName} por comuna: ${sectors.map(sector => `${sector.name}: ${sector.count}`).join('; ')}.`);
    }
    return {
      intro: count > 0
        ? `${count} ${count === 1 ? 'perfil publicado' : 'perfiles publicados'} en ${locationName}${context}. Consulta los anuncios de ${names.slice(0, 3).join(', ') || locationName} en Paramours.`
        : `No hay perfiles publicados en ${locationName}${context} actualmente.`,
      heading: `Catálogo de ${locationName}${context}`,
      paragraphs,
      faqs: []
    };
  }
}
