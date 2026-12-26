// AGUJERO NEGRO con disco de gas (Schwarzschild, la luz se curva paso a paso).
// Pegar entero en el campo Code de un nodo Custom. Salida: CMOT Float 4.
// Entradas, con estos nombres: Dir, Cam, Tiempo, AngPixel, Pixel, Disco, Doppler, Giro, GanCielo, Pasos, Ruido, Azul, Volumen, Cielo.
// Dir y Cam van en ejes de Unreal con el agujero en el origen y el disco en el plano Z = 0. 1 de Cam = 1 radio de Schwarzschild.
// Devuelve rgb = luz HDR lineal, a = cuanto se ve de lo que haya detras (estrellas).
#define AN_RIN 2.55
#define AN_ROUT 15.0
#define AN_RB 30.0
#define AN_TAU 6.2831853
#define AN_LAMINAS 6
#ifndef AN_LATLONG
#define AN_LATLONG 0 // 1 = Cielo es la textura 2D cielo-profundo-latlong.exr en vez del cubo
#endif
#if AN_LATLONG
#define AN_TCIELO Texture2D
#else
#define AN_TCIELO TextureCube
#endif

struct FAgujeroNegro
{
	float Tiempo, AngPixel, Disco, Doppler, Giro;

	// color de cuerpo negro con luminancia 1
	float3 CuerpoNegro(float T)
	{
		float3 l = float3(610.0, 545.0, 455.0);
		float3 e = 1.0 / (exp(1.4388e7 / (l * T)) - 1.0) / pow(l / 560.0, 5.0);
		e *= float3(1.126, 1.0, 0.914);
		return e / dot(e, float3(0.2126, 0.7152, 0.0722));
	}

	float Grosor(float r) { return 0.018 + 0.030 * r; }
	float Borde(float r) { return smoothstep(AN_RIN * 0.97, AN_RIN * 1.16, r) * (1.0 - smoothstep(AN_ROUT * 0.52, AN_ROUT, r)); }

	float Vetas(Texture2D Ruido, SamplerState RuidoSampler, float ph, float r, float k, float lod)
	{
		float q = ph / AN_TAU;
		float a = Ruido.SampleLevel(RuidoSampler, float2(q * 3.0 + k * 0.37, r * 0.21 + k * 0.23), max(0.0, lod - 2.2)).r;
		float b = Ruido.SampleLevel(RuidoSampler, float2(q * 5.0 - k * 0.11, r * 0.62 + a * 0.10 + k * 0.51), max(0.0, lod - 0.7)).g;
		float c = Ruido.SampleLevel(RuidoSampler, float2(q * 11.0 + k * 0.7, r * 1.75 + a * 0.16), max(0.0, lod + 0.8)).r;
		float d = Ruido.SampleLevel(RuidoSampler, float2(q * 17.0 + k * 0.3, r * 5.2 + b * 0.12), max(0.0, lod + 2.4)).b;
		return a * 0.42 + b * 0.30 + c * 0.34 + (d - 0.5) * 0.26;
	}

	// una lamina de gas: rgb = luz emitida, a = opacidad
	float4 Lamina(Texture2D Ruido, SamplerState RuidoSampler, float3 h, float3 d, float s, float k, float camino)
	{
		float r = length(h.xz);
		float e = Borde(r);
		if (e <= 0.0) return float4(0.0, 0.0, 0.0, 0.0);
		float ph = atan2(h.z, h.x);
		float cosT = abs(d.y) / length(d);
		float lod = log2(max(camino * AngPixel, 2e-5) * 512.0) + 0.5 * log2(1.0 / max(cosT, 0.05));
		float w = Giro * 2.3 * pow(r, -1.5);
		float P = 11.0;
		float t = Tiempo / P + k * 0.31;
		float a = frac(t), b = frac(t + 0.5);
		float wa = 1.0 - abs(2.0 * a - 1.0);
		float n = lerp(Vetas(Ruido, RuidoSampler, ph - w * (b - 0.5) * P + 1.7, r, k + 2.0, lod), Vetas(Ruido, RuidoSampler, ph - w * (a - 0.5) * P, r, k, lod), smoothstep(0.0, 1.0, wa));
		float fil = smoothstep(0.30, 0.74, n);
		float x = AN_RIN / r;
		// densa y lisa por dentro, deshilachada por fuera
		float dens = lerp(0.10 + 1.55 * fil * fil, 1.05 * (0.45 + 0.8 * fil), saturate(x * 1.5 - 0.55));
		float tau = dens * e * exp(-s * s * 1.3) * (0.30 + 1.0 * x) * 0.62;
		float al = 1.0 - exp(-tau / max(cosT, 0.10));
		float I = 34.0 * pow(x, 2.55) * (0.22 + 1.55 * fil * fil) + 0.07 * fil;
		float T = 1380.0 + 5300.0 * pow(x, 1.05) + 650.0 * (fil - 0.5);
		// Doppler y corrimiento gravitatorio, suavizados
		float3 tg = float3(-h.z, 0.0, h.x) / r * sign(Giro);
		float v = min(0.62, sqrt(0.5 / max(r - 1.0, 0.6)));
		float D = sqrt(1.0 - v * v) / (1.0 + v * dot(tg, normalize(d)));
		D *= sqrt(1.0 - 1.0 / r) * 1.12;
		float g = pow(D, Doppler);
		return float4(CuerpoNegro(T * g) * I * g * g * g * Disco, al);
	}

	float3 CieloProfundo(AN_TCIELO Cielo, SamplerState CieloSampler, Texture3D Volumen, SamplerState VolumenSampler, float3 d, float Gan)
	{
#if AN_LATLONG
		float3 c = Cielo.SampleLevel(CieloSampler, float2(atan2(d.z, d.x) / AN_TAU + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265), 0.0).rgb;
#else
		float3 c = Cielo.SampleLevel(CieloSampler, d, 0.0).rgb;
#endif
		float g = Volumen.SampleLevel(VolumenSampler, d * 17.0, 0.0).b * Volumen.SampleLevel(VolumenSampler, d * 29.0 + 0.4, 0.0).b;
		return c * Gan * (0.72 + 1.5 * g);
	}

	float4 Pinta(float3 DirUE, float3 CamUE, float2 Pixel, float GanCielo, int Pasos,
		Texture2D Ruido, SamplerState RuidoSampler, Texture2D Azul,
		Texture3D Volumen, SamplerState VolumenSampler, AN_TCIELO Cielo, SamplerState CieloSampler)
	{
		// de Unreal (X delante, Y derecha, Z arriba) a los ejes del calculo (X derecha, Y arriba, -Z delante)
		float3 d = normalize(float3(DirUE.y, DirUE.z, -DirUE.x));
		float3 cam = float3(CamUE.y, CamUE.z, -CamUE.x);
		float3 p = cam;
		float bn = Azul.Load(int3(int2(Pixel) & 63, 0)).r;
		float camino = 0.0;
		float R0 = length(p);
		float3 col = float3(0.0, 0.0, 0.0);
		float T = 1.0;
		bool hit = false, dentro = true;
		if (R0 > AN_RB)
		{
			float b = dot(p, d), c = R0 * R0 - AN_RB * AN_RB, q = b * b - c;
			if (q < 0.0 || b > 0.0) dentro = false;
			else { float t = -b - sqrt(q); p += d * t; camino += t; }
		}
		if (!dentro)
		{
			// lejos del agujero: desvio debil y ya
			float3 cl = p - d * dot(p, d);
			float bb = max(length(cl), 1.0);
			float f = dot(cam, d) < 0.0 ? 2.0 / bb : (1.0 + dot(normalize(cam), -d)) / bb;
			d = normalize(d - cl / bb * f);
		}
		else
		{
			float3 L = cross(p, d);
			float h2 = dot(L, L);
			float a0 = p.y / Grosor(length(p.xz));
			[loop] for (int i = 0; i < Pasos; i++)
			{
				float r2 = dot(p, p), r = sqrt(r2);
				if (r < 1.0) { hit = true; break; }
				if (r > AN_RB && dot(p, d) > 0.0) break;
				float rc = length(p.xz);
				float Hz = Grosor(rc) * 2.3;
				float ay = abs(p.y);
				float dt = 0.085 * r;
				if (rc < AN_ROUT + 1.5)
				{
					float dy = max(abs(d.y), 0.02);
					float lim = ay > Hz ? (ay - Hz) / dy * 0.75 + 0.06 : max(0.05, Hz * 0.42 / max(abs(d.y), 0.22));
					dt = min(dt, lim);
				}
				if (i == 0) dt *= 0.35 + 0.65 * bn;
				float3 acc = -1.5 * h2 * p / (r2 * r2 * r);
				float3 d1 = d + acc * dt;
				float3 pn = p + (d + d1) * 0.5 * dt;
				float rcn = length(pn.xz);
				float a1 = pn.y / Grosor(rcn);
				// laminas cruzadas en este paso, en orden
				if (min(a0, a1) < 1.01 && max(a0, a1) > -1.01 && min(rc, rcn) < AN_ROUT && max(rc, rcn) > AN_RIN * 0.95)
				{
					[loop] for (int k = 0; k < AN_LAMINAS; k++)
					{
						float kk = a1 < a0 ? float(AN_LAMINAS - 1 - k) : float(k);
						float s = (kk / float(AN_LAMINAS - 1)) * 2.0 - 1.0;
						if ((a0 - s) * (a1 - s) < 0.0)
						{
							float f = (a0 - s) / (a0 - a1);
							float4 q = Lamina(Ruido, RuidoSampler, lerp(p, pn, f), d1, s, kk, camino + f * dt);
							col += T * q.rgb * q.a;
							T *= 1.0 - q.a;
						}
					}
				}
				// neblina luminosa pegada al disco
				if (rc < AN_ROUT && rc > AN_RIN * 0.9)
				{
					float yy = p.y / Hz;
					float x = AN_RIN / rc;
					float hz = exp(-yy * yy * 1.6) * Borde(rc);
					float wis = Volumen.SampleLevel(VolumenSampler, float3(p.x * 0.11, p.z * 0.11 + Tiempo * 0.004, p.y * 0.5), 1.0).g;
					hz *= 0.35 + 1.5 * smoothstep(0.35, 0.75, wis);
					col += T * CuerpoNegro(1450.0 + 3600.0 * x) * hz * pow(x, 2.1) * 1.35 * Disco * dt;
					T *= exp(-hz * 0.10 * x * dt);
				}
				camino += dt; p = pn; d = d1; a0 = a1;
				if (T < 0.004) { hit = true; break; }
			}
		}
		if (!hit) col += T * CieloProfundo(Cielo, CieloSampler, Volumen, VolumenSampler, normalize(d), GanCielo);
		return float4(min(col, 900.0), hit ? 0.0 : T);
	}
};

FAgujeroNegro AN;
AN.Tiempo = Tiempo; AN.AngPixel = AngPixel; AN.Disco = Disco; AN.Doppler = Doppler; AN.Giro = Giro;
return AN.Pinta(Dir, Cam, Pixel, GanCielo, int(Pasos), Ruido, RuidoSampler, Azul, Volumen, VolumenSampler, Cielo, CieloSampler);
