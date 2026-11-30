[out:json][timeout:600];
(
  nwr["amenity"="dive_centre"];
  nwr["shop"="scuba_diving"];
  nwr["sport"~"scuba|diving|snorkel"];
  nwr[~"^scuba_diving"~"."];
  nwr["historic"="wreck"];
  nwr["seamark:type"="wreck"];
);
out center tags;
