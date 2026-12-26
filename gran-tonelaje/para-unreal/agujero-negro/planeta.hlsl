// PLANETA gaseoso con anillos, atmosfera y sol.
// Pegar entero en el campo Code de un nodo Custom. Salida: CMOT Float 4.
// Entradas, con estos nombres: Dir, Cam, Tiempo, AngPixel, Sol, ColorSol, BandaA, BandaB, BandaC, Atmosfera, VerSol, GanCielo, Ruido, Volumen, Cielo.
// Dir, Cam y Sol van en ejes de Unreal con el planeta en el origen y los anillos en el plano Z = 0. 1 de Cam = 1 radio del planeta.
// Devuelve rgb = luz HDR lineal, a = cuanto se ve de lo que haya detras (estrellas).
#define PL_R1 1.30
#define PL_R2 2.75
#define PL_TAU 6.2831853
#ifndef PL_LATLONG
#define PL_LATLONG 0 // 1 = Cielo es la textura 2D cielo-profundo-latlong.exr en vez del cubo
#endif
#if PL_LATLONG
#define PL_TCIELO Texture2D
#else
#define PL_TCIELO TextureCube
#endif

struct FPlaneta
{
	float Hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }

	float Anillo(Texture2D Ruido, SamplerState RuidoSampler, float r, float lod)
	{
		float x = (r - PL_R1) / (PL_R2 - PL_R1);
		if (x < 0.0 || x > 1.0) return 0.0;
		float a = Ruido.SampleLevel(RuidoSampler, float2(x * 0.9, 0.37), max(0.0, lod - 3.0)).r;
		float b = Ruido.SampleLevel(RuidoSampler, float2(x * 3.7, 0.61), max(0.0, lod - 1.0)).g;
		float c = Ruido.SampleLevel(RuidoSampler, float2(x * 13.0, 0.13), max(0.0, lod + 0.8)).r;
		float d = Ruido.SampleLevel(RuidoSampler, float2(x * 41.0, 0.83), max(0.0, lod + 2.5)).b;
		float n = a * 0.6 + b * 0.34 + c * 0.34 + (d - 0.5) * 0.30;
		float v = 0.06 + 0.94 * smoothstep(0.42, 0.92, n);
		v *= smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.94, 1.0, x));
		v *= 1.0 - 0.94 * (1.0 - smoothstep(0.010, 0.018, abs(x - 0.60))); // hueco limpio
		v *= 1.0 - 0.80 * (1.0 - smoothstep(0.003, 0.007, abs(x - 0.83)));
		return v;
	}

	float3 CieloProfundo(PL_TCIELO Cielo, SamplerState CieloSampler, Texture3D Volumen, SamplerState VolumenSampler, float3 d, float Gan)
	{
#if PL_LATLONG
		float3 c = Cielo.SampleLevel(CieloSampler, float2(atan2(d.z, d.x) / PL_TAU + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265), 0.0).rgb;
#else
		float3 c = Cielo.SampleLevel(CieloSampler, d, 0.0).rgb;
#endif
		float g = Volumen.SampleLevel(VolumenSampler, d * 17.0, 0.0).b * Volumen.SampleLevel(VolumenSampler, d * 29.0 + 0.4, 0.0).b;
		return c * Gan * (0.72 + 1.5 * g);
	}

	float4 Pinta(float3 DirUE, float3 CamUE, float3 SolUE, float3 ColorSol, float3 BandaA, float3 BandaB, float3 BandaC, float3 Atmosfera,
		float Tiempo, float AngPixel, float VerSol, float GanCielo,
		Texture2D Ruido, SamplerState RuidoSampler, Texture3D Volumen, SamplerState VolumenSampler, PL_TCIELO Cielo, SamplerState CieloSampler)
	{
		// de Unreal (X delante, Y derecha, Z arriba) a los ejes del calculo (X derecha, Y arriba, -Z delante)
		float3 rd = normalize(float3(DirUE.y, DirUE.z, -DirUE.x));
		float3 ro = float3(CamUE.y, CamUE.z, -CamUE.x);
		float3 sol = normalize(float3(SolUE.y, SolUE.z, -SolUE.x));
		float b = dot(ro, rd), c = dot(ro, ro) - 1.0, q = b * b - c;
		float tp = q > 0.0 && b < 0.0 ? -b - sqrt(q) : 1e5;
		// borde del planeta suavizado
		float bd = sqrt(max(dot(ro, ro) - b * b, 0.0));
		float cov = b < 0.0 ? 1.0 - smoothstep(1.0 + AngPixel * b * 0.8, 1.0 - AngPixel * b * 0.8, bd) : 0.0;
		float tr = -ro.y / rd.y;
		float4 aro = float4(0.0, 0.0, 0.0, 0.0);
		if (tr > 0.0)
		{
			float3 h = ro + rd * tr;
			float r = length(h);
			float foot = tr * AngPixel / max(abs(rd.y), 0.0012);
			float lod = log2(max(foot, 1e-5) * 512.0 / (PL_R2 - PL_R1));
			float dn = Anillo(Ruido, RuidoSampler, r, lod);
			if (dn > 0.0)
			{
				// grumos cercanos para que el plano tenga grano
				float l2 = log2(max(foot * 0.6, 1e-6) * 512.0 * 9.0);
				float gr = Ruido.SampleLevel(RuidoSampler, h.xz * 9.0, max(0.0, l2)).b * 0.45 + Ruido.SampleLevel(RuidoSampler, h.xz * 41.0, max(0.0, l2 + 2.2)).b * 0.35 + Ruido.SampleLevel(RuidoSampler, h.xz * 150.0, max(0.0, l2 + 4.1)).a * 0.35;
				dn *= lerp(1.0, 0.25 + 1.45 * gr, 1.0 - smoothstep(1.0, 7.0, l2));
				float al = 1.0 - exp(-dn * 1.5 / max(abs(rd.y), 0.16));
				// sombra del planeta sobre los anillos
				float s = dot(h, sol);
				float3 pr = h - sol * s;
				float sh = s > 0.0 ? 1.0 : smoothstep(0.985, 1.03, length(pr));
				float cs = dot(rd, sol);
				float ph = 0.10 + 0.13 * Hg(cs, 0.55) + 0.55 * pow(saturate(cs), 40.0);
				float3 cc = lerp(float3(0.20, 0.25, 0.32), float3(1.0, 0.94, 0.85), smoothstep(0.10, 1.0, dn));
				float3 rebote = BandaA * 0.10 * exp(-(r - 1.0) * 1.3) * saturate(0.5 - 0.5 * dot(normalize(h), sol));
				aro = float4(cc * (ColorSol * ph * sh * 0.20 + rebote), al);
				aro.a *= smoothstep(0.0, 0.002, abs(rd.y) + 0.0006);
			}
		}
		float3 pc = float3(0.0, 0.0, 0.0);
		if (tp < 1e4)
		{
			float3 n = ro + rd * tp;
			float lat = n.y, lon = atan2(n.z, n.x) / PL_TAU;
			float w1 = Ruido.SampleLevel(RuidoSampler, float2(lon * 4.0 + Tiempo * 0.0004, lat * 0.9), 1.0).r - 0.5;
			float w2 = Ruido.SampleLevel(RuidoSampler, float2(lon * 11.0 - Tiempo * 0.0009, lat * 3.1 + w1 * 0.10), 0.5).g - 0.5;
			float w3 = Ruido.SampleLevel(RuidoSampler, float2(lon * 27.0 + w2 * 0.05, lat * 8.0 + w1 * 0.2), 0.0).r - 0.5;
			float y = lat + w1 * 0.075 * (1.0 - lat * lat) + w2 * 0.018 + w3 * 0.007;
			float band = Ruido.SampleLevel(RuidoSampler, float2(0.21, y * 0.85), 2.0).r;
			float band2 = Ruido.SampleLevel(RuidoSampler, float2(0.71, y * 2.7), 1.0).g;
			float3 al = lerp(BandaA, BandaB, smoothstep(0.30, 0.70, band));
			al = lerp(al, BandaC, smoothstep(0.45, 0.95, band2 + w3 * 0.5) * 0.55);
			al *= 0.86 + 0.28 * (w3 + 0.5);
			float nl = dot(n, sol);
			float dia = smoothstep(-0.05, 0.06, nl) * saturate(nl * 0.94 + 0.06);
			// sombra de los anillos sobre las nubes
			float ts = -n.y / sol.y;
			float rs = ts > 0.0 ? length(n + sol * ts) : 0.0;
			float rsh = 1.0 - 0.88 * Anillo(Ruido, RuidoSampler, rs, 2.6);
			float mu = max(dot(n, -rd), 0.0);
			float3 lit = al * ColorSol * dia * rsh * 0.32 * (0.55 + 0.45 * mu);
			float fr = pow(1.0 - mu, 3.2);
			lit += Atmosfera * ColorSol * fr * 0.26 * smoothstep(-0.30, 0.35, nl);
			lit += Atmosfera * 0.0035 * (0.3 + fr);
			// crepusculo rojizo en el terminador
			float cr = (nl - 0.02) * 13.0;
			lit += float3(1.0, 0.36, 0.12) * ColorSol * 0.045 * exp(-cr * cr) * (0.4 + fr);
			pc = lit;
		}
		// halo de atmosfera por fuera del disco
		float3 halo = float3(0.0, 0.0, 0.0);
		if (b < 0.0)
		{
			float dd = max(bd - 1.0, 0.0);
			float3 cn = (ro - rd * b) / max(bd, 1e-4);
			float nl = dot(cn, sol);
			float fwd = Hg(dot(rd, sol), 0.72) * 0.10;
			halo = Atmosfera * ColorSol * exp(-dd * 95.0) * smoothstep(-0.42, 0.30, nl) * (0.12 + fwd) * (1.0 - cov);
			halo += float3(1.0, 0.75, 0.5) * ColorSol * exp(-dd * 260.0) * smoothstep(-0.35, 0.1, nl) * fwd * 0.6 * (1.0 - cov);
		}
		float3 bg = CieloProfundo(Cielo, CieloSampler, Volumen, VolumenSampler, rd, GanCielo);
		float ang = acos(clamp(dot(rd, sol), -1.0, 1.0));
		float sd = 1.0 - smoothstep(0.0066, 0.0082, ang);
		float3 astro = ColorSol * (sd * 240.0 * VerSol + 0.55 * exp(-ang * 70.0) + 0.05 * exp(-ang * 14.0));
		float3 col;
		if (tr > 0.0 && tr < (tp < 1e4 ? tp : 1e5)) // anillo por delante de todo
			col = aro.rgb * aro.a + (lerp(bg + astro, pc, cov) + halo) * (1.0 - aro.a * 0.96);
		else
			col = lerp((bg + astro) * (1.0 - aro.a * 0.96) + aro.rgb * aro.a, pc, cov) + halo;
		return float4(min(col, 900.0), (1.0 - cov) * (1.0 - aro.a));
	}
};

FPlaneta PL;
return PL.Pinta(Dir, Cam, Sol, ColorSol, BandaA, BandaB, BandaC, Atmosfera, Tiempo, AngPixel, VerSol, GanCielo, Ruido, RuidoSampler, Volumen, VolumenSampler, Cielo, CieloSampler);
