// Wait for the DOM to be fully loaded before running the script
document.addEventListener('DOMContentLoaded', function () {

    // =========================================================================
    // --- GLOBAL APPLICATION STATE ---
    // =========================================================================
    // We use localStorage to persist data between page loads.
    // This function safely gets and parses data, providing defaults.
    function getAppState() {
        const defaultState = {
            settings: {
                fleetSize: 50,
                numChargers: 20,
                avgBattery: 70,
                peakPrice: 12000,
                offPeakPrice: 2500,
                strategy: 'v2g'
            },
            fleet: [
                { id: 'Bus-01', status: 'Charging', soc: 85, next: '7:00 AM', health: 'Good' },
                { id: 'Bus-02', status: 'Discharging', soc: 60, next: '7:00 AM', health: 'Good' },
                { id: 'Bus-03', status: 'Parked', soc: 95, next: '7:15 AM', health: 'Good' },
                { id: 'Maint-01', status: 'In-Use', soc: 40, next: 'N/A', health: 'Good' },
                { id: 'Bus-04', status: 'Charging', soc: 30, next: '7:15 AM', health: 'Check Battery' },
                { id: 'Bus-05', status: 'Parked', soc: 100, next: '7:30 AM', health: 'Good' },
                { id: 'Maint-02', status: 'Charging', soc: 70, next: '8:00 AM', health: 'Good' },
            ],
            analytics: { // This data remains static for the demo
                costSavings: 412030,
                co2Saved: '1.2 Tons',
                peakShaved: '18.5 MW',
                todayCost: 120450,
                gridStatus: 'Stable',
                peakLoad: '110 MW'
            }
        };

        let appState = defaultState;
        try {
            const storedState = localStorage.getItem('fleetAppState');
            if (storedState) {
                appState = JSON.parse(storedState);
                // Ensure all default keys exist
                appState.settings = { ...defaultState.settings, ...appState.settings };
                appState.fleet = appState.fleet || defaultState.fleet;
                appState.analytics = defaultState.analytics; // Analytics not saved, reset to default
            }
        } catch (e) {
            console.error("Could not parse appState from localStorage", e);
            appState = defaultState; // Reset on error
        }
        return appState;
    }

    // Function to save the state to localStorage
    function saveAppState() {
        try {
            // Only save settings and fleet list
            const stateToSave = {
                settings: appState.settings,
                fleet: appState.fleet
            };
            localStorage.setItem('fleetAppState', JSON.stringify(stateToSave));
        } catch (e) {
            console.error("Could not save appState to localStorage", e);
        }
    }

    // Initialize the state
    let appState = getAppState();
    
    const VEHICLE_STATUSES = ['Parked', 'Charging', 'Discharging', 'In-Use'];

    // --- SVG ICONS for visualization ---
    const busIconSVG = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M17.921 1.913A.375.375 0 0017.625.375H6.375a.375.375 0 00-.296 1.538L3.02 9.578A.375.375 0 003 9.75v6.375c0 .207.168.375.375.375h.625a.375.375 0 00.375-.375V15h15.25v1.125c0 .207.168.375.375.375h.625a.375.375 0 00.375-.375V9.75a.375.375 0 00-.02-1.172l-3.059-7.665zM5.106 9h13.789l2.25 5.625H2.856L5.106 9zM6.75 18a2.25 2.25 0 100 4.5 2.25 2.25 0 000-4.5zM17.25 18a2.25 2.25 0 100 4.5 2.25 2.25 0 000-4.5z" />
                        </svg>`;
    const plugIconSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                          <path d="M12.232 4.232a2.5 2.5 0 0 1 3.536 3.536l-1.225 1.224a.75.75 0 0 0 1.061 1.06l1.224-1.224a4 4 0 0 0-5.656-5.656l-3 3a4 4 0 0 0 .225 5.865.75.75 0 0 0 .976-.05 2.5 2.5 0 0 1 3.22-4.498l1.172-1.172Z" />
                          <path d="M7.768 15.768a2.5 2.5 0 0 1-3.536-3.536l1.225-1.224a.75.75 0 0 0-1.06-1.06l-1.224 1.224a4 4 0 0 0 5.656 5.656l3-3a4 4 0 0 0-.225-5.865.75.75 0 0 0-.976.05 2.5 2.5 0 0 1-3.22 4.498l-1.172 1.172Z" />
                        </svg>`;


    // --- CHART.JS GLOBAL CONFIG (FOR DARK MODE) ---
    Chart.defaults.color = '#d1d5db';
    Chart.defaults.borderColor = '#374151';
    Chart.defaults.plugins.legend.position = 'bottom';
    Chart.defaults.plugins.legend.labels.color = '#d1d5db';
    
    let costChartInstance = null;
    let gridLoadChartInstance = null;

    // =========================================================================
    // --- HELPER FUNCTIONS ---
    // =========================================================================
    
    function formatCurrency(value) {
        return new Intl.NumberFormat('en-IN', { 
            style: 'currency', 
            currency: 'INR',
            minimumFractionDigits: 0,
            maximumFractionDigits: 0
        }).format(value);
    }

    // =========================================================================
    // --- RENDER FUNCTIONS ---
    // =========================================================================
    
    function renderDashboard() {
        const { fleet, settings, analytics } = appState;
        document.getElementById('kpi-vehicles-online').innerText = `${fleet.length} / ${settings.fleetSize}`;
        document.getElementById('kpi-energy-cost').innerText = formatCurrency(analytics.todayCost);
        document.getElementById('kpi-grid-status').innerText = analytics.gridStatus;
        document.getElementById('kpi-peak-load').innerText = `${analytics.peakLoad}`;
    }

    function renderFleetTable() {
        const tableBody = document.getElementById('fleet-table-body');
        if (!tableBody) return;

        tableBody.innerHTML = ''; 
        
        const statusClasses = {
            'Charging': 'status-charging',
            'Discharging': 'status-discharging',
            'Parked': 'status-parked',
            'In-Use': 'status-in-use'
        };

        appState.fleet.forEach(vehicle => {
            const row = document.createElement('tr');
            const statusClass = statusClasses[vehicle.status] || 'status-parked';

            const statusOptions = VEHICLE_STATUSES.map(status => {
                const selected = (status === vehicle.status) ? 'selected' : '';
                return `<option value="${status}" ${selected}>${status}</option>`;
            }).join('');

            row.innerHTML = `
                <td><strong>${vehicle.id}</strong></td>
                <td>
                    <select class="vehicle-status-select ${statusClass}" data-vehicle-id="${vehicle.id}">
                        ${statusOptions}
                    </select>
                </td>
                <td>${vehicle.soc}%</td>
                <td>${vehicle.next}</td>
                <td>${vehicle.health}</td>
            `;
            tableBody.appendChild(row);
        });
    }

    function renderAnalytics() {
        const { analytics } = appState;
        document.getElementById('kpi-cost-savings').innerText = formatCurrency(analytics.costSavings);
        document.getElementById('kpi-co2-saved').innerText = analytics.co2Saved;
        document.getElementById('kpi-peak-shaved').innerText = analytics.peakShaved;
    }

    function renderSettingsForm() {
        const { settings } = appState;
        document.getElementById('setting-fleet-size').value = settings.fleetSize;
        document.getElementById('setting-num-chargers').value = settings.numChargers;
        document.getElementById('setting-battery-size').value = settings.avgBattery;
        document.getElementById('setting-peak-price').value = settings.peakPrice;
        document.getElementById('setting-offpeak-price').value = settings.offPeakPrice;
        document.getElementById('setting-strategy').value = settings.strategy;
    }
    
    function renderStrategyGuide() {
        const { fleet, settings } = appState;
        const numChargers = settings.numChargers;
        const numVehicles = fleet.length;

        // Get containers
        const chargerBay = document.getElementById('charger-bay-visual');
        const vehicleDepot = document.getElementById('vehicle-depot-visual');
        const chargerCountEl = document.getElementById('charger-count');
        const vehicleCountEl = document.getElementById('vehicle-count');
        const ratioEl = document.getElementById('strategy-ratio');
        const recommendationEl = document.getElementById('strategy-recommendation-text');

        // Update counts
        chargerCountEl.innerText = numChargers;
        vehicleCountEl.innerText = numVehicles;
        ratioEl.innerText = `${numVehicles} Vehicles / ${numChargers} Chargers`;

        // Clear existing icons
        chargerBay.innerHTML = '';
        vehicleDepot.innerHTML = '';

        // Get vehicle statuses
        const chargingVehicles = fleet.filter(v => v.status === 'Charging');
        const dischargingVehicles = fleet.filter(v => v.status === 'Discharging');
        
        // Render Chargers
        for (let i = 0; i < numChargers; i++) {
            const chargerIcon = document.createElement('div');
            chargerIcon.className = 'charger-icon-visual';
            let statusClass = 'idle';
            let svg = plugIconSVG.replace('currentColor', '#4b5563'); // Default idle color

            if (i < chargingVehicles.length) {
                statusClass = 'status-charging';
                svg = plugIconSVG.replace('currentColor', '#16a34a'); // Green
            } else if (i < chargingVehicles.length + dischargingVehicles.length) {
                statusClass = 'status-discharging';
                svg = plugIconSVG.replace('currentColor', '#d97706'); // Yellow
            }
            
            chargerIcon.classList.add(statusClass);
            chargerIcon.innerHTML = svg;
            chargerBay.appendChild(chargerIcon);
        }
        
        // Render Buses
        fleet.forEach(vehicle => {
            const busIcon = document.createElement('div');
            busIcon.className = 'bus-icon-visual';
            let statusClass = 'status-parked';
            if (vehicle.status === 'Charging') statusClass = 'status-charging';
            if (vehicle.status === 'Discharging') statusClass = 'status-discharging';
            if (vehicle.status === 'In-Use') statusClass = 'status-in-use';
            
            busIcon.classList.add(statusClass);
            busIcon.innerHTML = busIconSVG;
            vehicleDepot.appendChild(busIcon);
        });
        
        // Render Recommendation Text
        if (numVehicles > numChargers) {
            recommendationEl.innerHTML = `
                <strong>You have a "Constrained" Depot.</strong>
                <p>With more vehicles than chargers, your system must be smart.</p>
                <ul>
                    <li><strong>Recommendation:</strong> Use "V2G (Peak-Shave)" or "Smart Charging".</li>
                    <li><strong>How it works:</strong> The system will prioritize vehicles with the earliest departure times and rotate them on the chargers throughout the off-peak night.</li>
                    <li><strong>V2G Benefit:</strong> Vehicles that are not charging can be used to sell power back to the grid (discharging) during peak hours, maximizing your revenue.</li>
                </ul>
            `;
        } else {
             recommendationEl.innerHTML = `
                <strong>You have an "Ideal" or "Surplus" Depot.</strong>
                <p>With at least one charger per vehicle, your logic is simpler.</p>
                <ul>
                    <li><strong>Recommendation:</strong> Use "Smart Charging" to minimize costs by charging all vehicles during the cheapest off-peak hours.</li>
                    <li><strong>V2G Benefit:</strong> "V2G (Peak-Shave)" is still highly effective. You can have all vehicles discharge during peak price hours and then recharge during the off-peak valley.</li>
                </ul>
            `;
        }
    }

    // =========================================================================
    // --- CHARTING FUNCTIONS ---
    // =========================================================================
    
    function renderGridLoadChart() {
        const ctx = document.getElementById('gridLoadChart');
        if (!ctx) return; 

        const hours = [
            '12am', '1am', '2am', '3am', '4am', '5am', '6am', '7am', '8am', '9am',
            '10am', '11am', '12pm', '1pm', '2pm', '3pm', '4pm', '5pm', '6pm',
            '7pm', '8pm', '9pm', '10pm', '11pm'
        ];
        
        const netLoad = [
            100, 80, 70, 65, 60, 65, 80, 110, 130, 140, 150, 155, 150, 140,
            130, 135, 145, 180, 220, 210, 190, 170, 150, 120
        ];
        
        const fleetCharge = [
            0, 30, 30, 30, 30, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -20,
            -20, 0, 0, 0, 0
        ]; 

        const finalLoad = netLoad.map((load, index) => load + fleetCharge[index]);

        if (gridLoadChartInstance) {
            gridLoadChartInstance.destroy();
        }
        
        gridLoadChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: hours,
                datasets: [
                    {
                        label: 'Net Load (No Fleet)',
                        data: netLoad,
                        borderColor: 'rgb(239, 68, 68)',
                        backgroundColor: 'rgba(239, 68, 68, 0.2)',
                        borderWidth: 2,
                        fill: false,
                        tension: 0.3
                    },
                    {
                        label: 'Final Load (With V2G Fleet)',
                        data: finalLoad,
                        borderColor: 'rgb(14, 165, 233)',
                        backgroundColor: 'rgba(14, 165, 233, 0.2)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.3
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: { beginAtZero: true, title: { display: true, text: 'Power (MW)' } },
                    x: { title: { display: true, text: 'Hour of Day' } }
                },
                plugins: { tooltip: { mode: 'index', intersect: false } }
            }
        });
    }
    
    function renderCostChart() {
        const ctx = document.getElementById('costChart');
        if (!ctx) return; 

        const days = Array.from({length: 30}, (_, i) => `Day ${i + 1}`);
        const costs = Array.from({length: 30}, () => Math.floor(Math.random() * (15000 - 8000 + 1) + 8000));

        if (costChartInstance) {
            costChartInstance.destroy();
        }

        costChartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: days,
                datasets: [{
                    label: 'Daily Cost (₹)',
                    data: costs,
                    backgroundColor: 'rgba(14, 165, 233, 0.6)',
                    borderColor: 'rgb(14, 165, 233)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: { 
                        beginAtZero: true, 
                        title: { display: true, text: 'Cost (₹)' },
                        ticks: {
                            callback: function(value, index, values) {
                                return '₹' + (value / 1000) + 'k';
                            }
                        }
                    },
                    x: { title: { display: true, text: 'Date' }, grid: { display: false } }
                },
                plugins: {
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                return `Cost: ${formatCurrency(context.parsed.y)}`;
                            }
                        }
                    }
                }
            }
        });
    }

    // =========================================================================
    // --- EVENT LISTENER INITIALIZERS ---
    // =========================================================================
    
    function initSettingsPage() {
        const form = document.getElementById('settings-form');
        if (!form) return; 

        renderSettingsForm(); // Populate form with saved data

        form.addEventListener('submit', function(event) {
            event.preventDefault(); 
            
            appState.settings.fleetSize = parseInt(document.getElementById('setting-fleet-size').value, 10);
            appState.settings.numChargers = parseInt(document.getElementById('setting-num-chargers').value, 10);
            appState.settings.avgBattery = parseInt(document.getElementById('setting-battery-size').value, 10);
            appState.settings.peakPrice = parseInt(document.getElementById('setting-peak-price').value, 10);
            appState.settings.offPeakPrice = parseInt(document.getElementById('setting-offpeak-price').value, 10);
            appState.settings.strategy = document.getElementById('setting-strategy').value;
            
            saveAppState(); // Save changes to localStorage
            console.log('Settings Saved:', appState.settings);
            
            const button = form.querySelector('button');
            button.innerText = 'Settings Saved!';
            button.style.backgroundColor = '#16a34a'; // Green
            
            setTimeout(() => {
                button.innerText = 'Save Settings';
                button.style.backgroundColor = '#0ea5e9'; // Back to blue
            }, 2000);
        });
    }
    
    function initFleetPage() {
        const form = document.getElementById('add-vehicle-form');
        const tableBody = document.getElementById('fleet-table-body');
        if (!form || !tableBody) return;

        // Add visibility change listener to refresh data when returning to this page
        document.addEventListener('visibilitychange', function() {
            if (!document.hidden) {
                // Re-read from localStorage and re-render
                appState = getAppState();
                renderFleetTable();
            }
        });
        
        // Also add storage event listener for cross-tab updates
        window.addEventListener('storage', function(e) {
            if (e.key === 'fleetAppState') {
                appState = getAppState();
                renderFleetTable();
            }
        });
        
        renderFleetTable(); // Render table with saved data
        
        form.addEventListener('submit', function(event) {
            event.preventDefault();
            
            const idInput = document.getElementById('vehicle-id');
            const nextInput = document.getElementById('vehicle-next-departure');
            
            const newVehicle = {
                id: idInput.value,
                status: 'Parked',
                soc: 100,
                next: nextInput.value,
                health: 'Good'
            };
            
            appState.fleet.push(newVehicle);
            saveAppState(); // Save new fleet to localStorage
            console.log('Vehicle Added:', newVehicle);
            
            renderFleetTable();
            
            idInput.value = '';
            nextInput.value = '8:00 AM';
        });
        
        tableBody.addEventListener('change', function(event) {
            if (event.target.classList.contains('vehicle-status-select')) {
                const vehicleId = event.target.dataset.vehicleId;
                const newStatus = event.target.value;
                
                const vehicle = appState.fleet.find(v => v.id === vehicleId);
                if (vehicle) {
                    vehicle.status = newStatus;
                    saveAppState(); // Save status change to localStorage
                    console.log(`Vehicle ${vehicleId} status changed to ${newStatus}`);
                }
                
                renderFleetTable(); // Re-render to update colors
            }
        });
    }
    
    function initStrategyPage() {
        // Add visibility change listener to refresh data when returning to this page
        document.addEventListener('visibilitychange', function() {
            if (!document.hidden) {
                // Re-read from localStorage and re-render
                appState = getAppState();
                renderStrategyGuide();
            }
        });
        
        // Also add storage event listener for cross-tab updates
        window.addEventListener('storage', function(e) {
            if (e.key === 'fleetAppState') {
                appState = getAppState();
                renderStrategyGuide();
            }
        });
        
        renderStrategyGuide(); // Render with saved data
    }
    
    function initDashboardPage() {
        // Add visibility change listener to refresh data when returning to this page
        document.addEventListener('visibilitychange', function() {
            if (!document.hidden) {
                // Re-read from localStorage and re-render
                appState = getAppState();
                renderDashboard();
                renderGridLoadChart();
            }
        });
        
        // Also add storage event listener for cross-tab updates
        window.addEventListener('storage', function(e) {
            if (e.key === 'fleetAppState') {
                appState = getAppState();
                renderDashboard();
                renderGridLoadChart();
            }
        });
        
        renderDashboard(); // Render with saved data
        renderGridLoadChart();
    }
    
    function initAnalyticsPage() {
        renderAnalytics(); // Render with saved data
        renderCostChart();
    }

    function initInfoBoxes() {
        const hideButtons = document.querySelectorAll('.info-box-hide');
        hideButtons.forEach(button => {
            button.addEventListener('click', function() {
                this.closest('.info-box').style.display = 'none';
            });
        });
    }

    // =========================================================================
    // --- APP INITIALIZATION (Runs on Page Load) ---
    // =========================================================================
    
    // Universal initializers
    initInfoBoxes();
    
    // Page-specific initializers
    // This checks which page we are on and runs only the necessary code
    if (document.getElementById('page-dashboard')) {
        initDashboardPage();
    }
    
    if (document.getElementById('page-fleet')) {
        initFleetPage();
    }
    
    if (document.getElementById('page-analytics')) {
        initAnalyticsPage();
    }
    
    if (document.getElementById('page-settings')) {
        initSettingsPage();
    }
    
    if (document.getElementById('page-strategy')) {
        initStrategyPage();
    }

});