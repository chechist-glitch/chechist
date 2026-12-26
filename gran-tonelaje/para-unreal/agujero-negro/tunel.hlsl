// TUNEL del salto a la velocidad de la luz.
// Pegar entero en el campo Code de un nodo Custom. Salida: CMOT Float 4.
// Entradas, con estos nombres: Dir, Entrada, Avance, TinteA, TinteB, GanCielo, Ruido, Volumen, Cielo.
// Dir va en ejes de Unreal y el tunel avanza hacia +X. Entrada = 0 fuera, 1 dentro del salto.
// Devuelve rgb = luz HDR lineal, a = cuanto se ve de lo que haya detras (estrellas).
#define TU_TAU 6.2831853
#ifndef TU_LATLONG
#define TU_LATLONG 0 // 1 = Cielo es la textura 2D cielo-profundo-latlong.exr en vez del cubo
#endif
#if TU_LATLONG
#define TU_TCIELO Texture2D
#else
#define TU_TCIELO TextureCube
#endif

struct FTunel
{
	float3 CieloProfundo(TU_TCIELO Cielo, SamplerState CieloSampler, Texture3D Volumen, SamplerState VolumenSampler, float3 d, float Gan)
	{
#if TU_LATLONG
		float3 c = Cielo.SampleLevel(CieloSampler, float2(atan2(d.z, d.x) / TU_TAU + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265), 0.0).rgb;
#else
		float3 c = Cielo.SampleLevel(CieloSampler, d, 0.0).rgb;
#endif
		float g = Volumen.SampleLevel(VolumenSampler, d * 17.0, 0.0).b * Volumen.SampleLevel(VolumenSampler, d * 29.0 + 0.4, 0.0).b;
		return c * Gan * (0.72 + 1.5 * g);
	}

	float4 Pinta(float3 DirUE, float Entrada, float Avance, float3 TinteA, float3 TinteB, float GanCielo,
		Texture2D Ruido, SamplerState RuidoSampler, Texture3D Volumen, SamplerState VolumenSampler, TU_TCIELO Cielo, SamplerState CieloSampler)
	{
		// de Unreal (X delante, Y derecha, Z arriba) a los ejes del calculo (X derecha, Y arriba, -Z delante)
		float3 rd = normalize(float3(DirUE.y, DirUE.z, -DirUE.x));
		float c = -rd.z; // 1 = justo delante
		float th = acos(clamp(c, -1.0, 1.0));
		float a = atan2(rd.y, rd.x) / TU_TAU;
		float rr = max(tan(min(th, 3.0) * 0.5), 1e-3);
		float z = 1.0 / rr; // profundidad aparente en el tubo
		float lz = log(z);
		// cortinas de luz largas
		float n1 = Ruido.SampleLevel(RuidoSampler, float2(a * 3.0 + 0.10, z * 0.020 - Avance * 0.050), 0.0).g;
		float n2 = Ruido.SampleLevel(RuidoSampler, float2(a * 7.0 + 0.43, z * 0.045 - Avance * 0.110), 0.0).g;
		float n3 = Ruido.SampleLevel(RuidoSampler, float2(a * 23.0, z * 0.030 - Avance * 0.16), 0.0).r;
		float n4 = Ruido.SampleLevel(RuidoSampler, float2(a * 61.0, z * 0.012 - Avance * 0.21), 0.0).b;
		float cur = pow(saturate(n1 * 0.62 + n2 * 0.50 - 0.40), 3.0) * 2.6;
		float fino = pow(saturate(n3 * 0.7 + n4 * 0.62 - 0.44), 3.2) * 12.0;
		float hondo = smoothstep(0.02, 1.4, rr * 1.6);
		float fwd = exp(-th * th * 9.0), nucleo = exp(-th * th * 420.0), medio = exp(-th * th * 60.0);
		float3 ca = lerp(TinteA, TinteB, smoothstep(0.25, 0.75, Ruido.SampleLevel(RuidoSampler, float2(a * 2.0 + 0.3, z * 0.01 - Avance * 0.02), 1.0).r));
		// azul por delante, ambar por detras: efecto Doppler
		float3 dop = lerp(float3(1.25, 0.62, 0.30), float3(0.62, 0.86, 1.30), smoothstep(-0.5, 0.8, c));
		float3 col = ca * dop * (cur * 0.42 + fino * 0.55 * (0.35 + cur)) * (0.16 + 1.5 * fwd + 0.45 * hondo * exp(-th * 0.9));
		col += float3(0.80, 0.92, 1.10) * (nucleo * 85.0 + medio * 4.2 + fwd * 0.26);
		// anillos de choque que pasan
		float an = (frac(lz * 0.55 + Avance * 0.055) - 0.5) * 16.0;
		col += dop * exp(-an * an) * (0.25 + 1.2 * n2) * 0.42 * (0.25 + fwd);
		col *= Entrada;
		col += CieloProfundo(Cielo, CieloSampler, Volumen, VolumenSampler, rd, GanCielo) * (1.0 - Entrada) * 0.6;
		return float4(min(col, 900.0), 1.0 - Entrada);
	}
};

FTunel TU;
return TU.Pinta(Dir, Entrada, Avance, TinteA, TinteB, GanCielo, Ruido, RuidoSampler, Volumen, VolumenSampler, Cielo, CieloSampler);
