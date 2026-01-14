export interface PreferenceI {
    additional_info?: string;
    auto_return?: string;
    back_urls: {
        failure: string;
        pending: string;
        success: string;
    };
    binary_mode: boolean;
    client_id: string;
    collector_id: number;
    coupon_code: any;
    coupon_labels: any;
    date_created: string;
    date_of_expiration: any;
    expiration_date_from: any;
    expiration_date_to: any;
    expires: boolean;
    external_reference: string;
    id: string;
    init_point: string;
    internal_metadata: any;
    items: {
        id: string;
        category_id: string;
        currency_id: string;
        description: string;
        title: string;
        quantity: number;
        unit_price: number;
    }[];
    marketplace: string;
    marketplace_fee: number;
    metadata: any;
    notification_url: any;
    operation_type: string;
    payer: {
        phone: {
            area_code: string;
            number: string;
        };
        address: {
            zip_code: string;
            street_name: string;
            street_number: any;
        };
        email: "";
        identification: {
            number: string;
            type: string;
        };
        name: string;
        surname: string;
        date_created: any;
        last_purchase: any;
    };
    payment_methods: {
        default_card_id: any;
        default_payment_method_id: any;
        excluded_payment_methods: [
            {
                id: string;
            }
        ];
        excluded_payment_types: [
            {
                id: string;
            },
            {
                id: string;
            },
            {
                id: string;
            },
            {
                id: string;
            }
        ];
        installments: number;
        default_installments: any;
    };
    processing_modes: any;
    product_id?: any;
    preference_expired?: boolean;
    redirect_urls: {
        failure: string;
        pending: string;
        success: string;
    };
    sandbox_init_point: string;
    site_id: string;
    shipments: {
        default_shipping_method: any;
        receiver_address: {
            zip_code: string;
            street_name: string;
            street_number: any;
            floor: string;
            apartment: string;
            city_name: any;
            state_name: any;
            country_name: any;
            neighborhood: any;
        };
    };
    total_amount?: any;
    last_updated?: any;
    financing_group?: string;
    api_response: {
        status: number;
        headers: {
            date: ["Tue, 06 Jan 2026 19:27:31 GMT"];
            "content-type": ["application/json; charset=utf-8"];
            "content-length": ["862"];
            connection: ["keep-alive"];
            "content-encoding": ["gzip"];
            vary: ["Accept-Encoding"];
            "x-content-type-options": ["nosniff"];
            "x-request-id": ["bf4cb8d3-18d8-4b59-93b3-62a3b297cbff"];
            "x-xss-protection": ["1; mode=block"];
            "strict-transport-security": [
                "max-age=16070400; includeSubDomains; preload, max-age=31536000; includeSubDomains"
            ];
            "access-control-allow-origin": ["*"];
            "access-control-allow-headers": ["Content-Type"];
            "access-control-allow-methods": ["PUT, GET, POST, DELETE, OPTIONS"];
            "access-control-max-age": ["86400"];
            "timing-allow-origin": ["*"];
        };
    };
}
//# sourceMappingURL=mp.interface.d.ts.map