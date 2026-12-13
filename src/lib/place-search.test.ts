import { expect, it } from "vitest";
import { foundPlaces } from "./place-search";

const place = (lng: number, lat: number, properties: object) => ({ geometry: { coordinates: [lng, lat] }, properties });

it("keeps places in Nepal, with a name, where they are, and the spot the form takes", () => {
  expect(foundPlaces({ features: [
    place(85.31307934, 27.7014488, { name: "The Kathmandu Mall", street: "Kanti Path", locality: "Sundhara", city: "Kathmandu", countrycode: "NP" }),
    place(85.1, 26.2, { name: "A town in Bihar", countrycode: "IN" }),
    place(83.4, 27.6, { street: "No name", countrycode: "NP" }),
    place(83.443862, 27.6827731, { name: "Butwal", city: "Butwal", countrycode: "NP" }),
  ] })).toEqual([
    { name: "The Kathmandu Mall", area: "Kanti Path, Sundhara, Kathmandu", spot: { lat: 27.701449, lng: 85.313079 } },
    { name: "Butwal", area: "", spot: { lat: 27.682773, lng: 83.443862 } },
  ]);
});
